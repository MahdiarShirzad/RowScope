import {
  BadGatewayException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  DatabaseInfo,
  RelationColumn,
  RelationKind,
  RelationStructure,
  RelationSummary,
  SchemaInfo,
} from "@rowscope/shared-types";
import type { Pool } from "pg";

import type { ResolvedConnectionConfig } from "../connections/connection-config.js";
import { ConnectionAttemptError } from "../connections/connection-errors.js";
import { ConnectionService } from "../connections/connections.service.js";
import { ConnectionNotActiveError, ConnectionPoolManager } from "../connections/pool-manager.js";
import { toMetadataException } from "./explorer-errors.js";
import {
  findDatabase,
  findSchemaOid,
  listDatabases,
  listRelations,
  listSchemas,
  readColumns,
  readConstraints,
  readForeignKeys,
  readIndexes,
  readPrimaryKey,
  resolveRelation,
  resolveRelationForRows,
  type ResolvedRelation,
} from "./postgres-catalog.js";

export interface QueryBuilderSource {
  schema: string;
  relation: string;
  kind: RelationKind;
  columns: RelationColumn[];
}

/**
 * Read-only PostgreSQL metadata access for the Database Explorer.
 *
 * A saved connection has one configured database, but the explorer can target
 * other databases on the same server. Target pools are acquired from the
 * existing ConnectionPoolManager, which owns verification, reuse, eviction, and
 * shutdown. No pool is created directly by this service.
 */
@Injectable()
export class ExplorerService {
  constructor(
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(ConnectionPoolManager) private readonly pools: ConnectionPoolManager,
  ) {}

  async databases(connectionId: string, includeTemplates: boolean): Promise<DatabaseInfo[]> {
    const pool = await this.#primaryPool(connectionId);

    return this.#catalog(() => listDatabases(pool, includeTemplates));
  }

  async schemas(
    connectionId: string,
    database: string,
    includeSystem: boolean,
  ): Promise<SchemaInfo[]> {
    await this.#assertDatabaseTarget(connectionId, database);
    const pool = await this.#poolFor(connectionId, database);

    return this.#catalog(() => listSchemas(pool, includeSystem));
  }

  async relations(
    connectionId: string,
    database: string,
    schema: string,
  ): Promise<RelationSummary[]> {
    await this.#assertDatabaseTarget(connectionId, database);
    const pool = await this.#poolFor(connectionId, database);

    const schemaOid = await this.#catalog(() => findSchemaOid(pool, schema));

    if (!schemaOid) {
      throw new NotFoundException(`Schema "${schema}" was not found in database "${database}".`);
    }

    return this.#catalog(() => listRelations(pool, schema, schemaOid));
  }

  async structure(
    connectionId: string,
    database: string,
    schema: string,
    relationName: string,
  ): Promise<RelationStructure> {
    await this.#assertDatabaseTarget(connectionId, database);
    const pool = await this.#poolFor(connectionId, database);

    const relation = await this.#catalog(() => resolveRelation(pool, schema, relationName));

    if (!relation) {
      throw new NotFoundException(
        `Relation "${schema}.${relationName}" was not found in database "${database}".`,
      );
    }

    const [columns, primaryKey, foreignKeys, indexes, constraints] = await this.#catalog(() =>
      Promise.all([
        readColumns(pool, relation.oid),
        readPrimaryKey(pool, relation.oid),
        readForeignKeys(pool, relation.oid),
        readIndexes(pool, relation.oid),
        readConstraints(pool, relation.oid),
      ]),
    );

    return {
      ...this.#structureHeader(relation),
      columns,
      primaryKey,
      foreignKeys,
      indexes,
      constraints,
    };
  }

  /**
   * Read the columns of every table in a visual query. Each relation must have
   * SELECT privilege, so the Query Builder cannot read metadata for objects the
   * connected user cannot query. Foreign keys for join suggestions come from
   * the existing relation-structure endpoint.
   */
  async queryBuilderSources(
    connectionId: string,
    database: string,
    sources: { schema: string; relation: string }[],
  ): Promise<QueryBuilderSource[]> {
    await this.#assertDatabaseTarget(connectionId, database);
    const pool = await this.#poolFor(connectionId, database);

    return this.#catalog(async () => {
      const result: QueryBuilderSource[] = [];

      for (const source of sources) {
        const relation = await resolveRelationForRows(pool, source.schema, source.relation);

        if (!relation) {
          throw new NotFoundException(
            `Relation "${source.schema}.${source.relation}" was not found, or the connected user cannot read it.`,
          );
        }

        result.push({
          schema: relation.schema,
          relation: relation.name,
          kind: relation.kind,
          columns: await readColumns(pool, relation.oid),
        });
      }

      return result;
    });
  }

  /**
   * Resolve a managed pool for a validated database target. Record browsing
   * reuses this instead of creating its own pool lifecycle.
   */
  async requireTargetPool(connectionId: string, database: string): Promise<Pool> {
    await this.#assertDatabaseTarget(connectionId, database);

    return this.#poolFor(connectionId, database);
  }

  #structureHeader(relation: ResolvedRelation) {
    return {
      schema: relation.schema,
      name: relation.name,
      kind: relation.kind,
      owner: relation.owner,
      estimatedRows: relation.estimatedRows,
      totalSizeBytes: relation.totalSizeBytes,
      comment: relation.comment,
      viewDefinition: relation.viewDefinition,
    };
  }

  async #primaryPool(connectionId: string): Promise<Pool> {
    const existing = this.pools.getActivePrimaryPool(connectionId);

    if (existing) {
      return existing;
    }

    const config = await this.connections.requireActiveConfig(connectionId);

    return this.#acquirePool(connectionId, config, config.database);
  }

  async #poolFor(connectionId: string, database: string): Promise<Pool> {
    const existing = this.pools.getActiveDatabasePool(connectionId, database);

    if (existing) {
      return existing;
    }

    const config = await this.connections.requireActiveConfig(connectionId);

    return this.#acquirePool(connectionId, config, database);
  }

  async #acquirePool(
    connectionId: string,
    config: ResolvedConnectionConfig,
    database: string,
  ): Promise<Pool> {
    try {
      return await this.pools.getDatabasePool(connectionId, config, database);
    } catch (error) {
      throw this.#poolException(error);
    }
  }

  /**
   * Verify the target exists and is connectable before opening a pool, so
   * missing and forbidden databases produce stable 404/403 responses instead of
   * a generic driver failure.
   */
  async #assertDatabaseTarget(connectionId: string, database: string): Promise<DatabaseInfo> {
    const pool = await this.#primaryPool(connectionId);
    const info = await this.#catalog(() => findDatabase(pool, database));

    if (!info) {
      throw new NotFoundException(`Database "${database}" was not found.`);
    }

    if (!info.allowConnections || !info.canConnect) {
      throw new ConflictException(
        `The connected user cannot open database "${database}". Check CONNECT privileges and the database's connection settings.`,
      );
    }

    return info;
  }

  async #catalog<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw toMetadataException(error);
    }
  }

  #poolException(error: unknown): Error {
    if (error instanceof ConnectionNotActiveError) {
      return new ConflictException(
        "The connection is not active. Connect it before exploring its databases.",
      );
    }

    if (error instanceof ConnectionAttemptError) {
      return new BadGatewayException(error.safeMessage);
    }

    return error instanceof Error ? error : new Error("Could not open the database target.");
  }
}
