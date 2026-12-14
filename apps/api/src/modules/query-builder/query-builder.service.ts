import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  SavedVisualQuery,
  SavedVisualQueryCreateInput,
  SavedVisualQueryUpdateInput,
  VisualQueryDefinition,
  VisualQueryExecuteRequest,
  VisualQueryExecuteResponse,
  VisualQueryPreviewResponse,
} from "@rowscope/shared-types";
import { generateVisualSql, VisualSqlError } from "@rowscope/query-builder";
import { MAX_VISUAL_QUERY_NAME_LENGTH } from "@rowscope/validators";

import { isUniqueConstraintError } from "../connections/metadata/connection-repository.js";
import { ExplorerService } from "../explorer/explorer.service.js";
import { SqlExecutionService } from "../queries/sql-execution.service.js";
import { SavedQueryRepository } from "./saved-query-repository.js";
import { validateVisualQueryMetadata } from "./visual-query-validation.js";

const NAME_CONFLICT_MESSAGE = "A saved query with this name already exists for this database.";

/**
 * The Query Builder owns no SQL execution engine. It validates visual
 * definitions against managed-pool metadata, generates SQL with the shared
 * generator, and hands the statement to the existing SQL execution service.
 */
@Injectable()
export class QueryBuilderService {
  constructor(
    @Inject(ExplorerService) private readonly explorer: ExplorerService,
    @Inject(SqlExecutionService) private readonly execution: SqlExecutionService,
    @Inject(SavedQueryRepository) private readonly saved: SavedQueryRepository,
  ) {}

  async preview(
    connectionId: string,
    database: string,
    definition: VisualQueryDefinition,
  ): Promise<VisualQueryPreviewResponse> {
    const metadata = await this.explorer.queryBuilderSources(
      connectionId,
      database,
      definition.sources.map((source) => ({
        schema: source.schema,
        relation: source.relation,
      })),
    );

    validateVisualQueryMetadata(definition, metadata);

    try {
      return generateVisualSql(definition);
    } catch (error) {
      if (error instanceof VisualSqlError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }
  }

  async execute(
    connectionId: string,
    database: string,
    request: VisualQueryExecuteRequest,
  ): Promise<VisualQueryExecuteResponse> {
    const generated = await this.preview(connectionId, database, request.query);
    const execution = await this.execution.execute(connectionId, database, {
      executionId: request.executionId,
      sql: generated.sql,
      parameters: generated.parameters,
    });

    return { ...generated, execution };
  }

  list(connectionId: string, database?: string): SavedVisualQuery[] {
    return this.saved.list({ connectionId, database });
  }

  async create(
    connectionId: string,
    input: SavedVisualQueryCreateInput,
  ): Promise<SavedVisualQuery> {
    const definition = input.definition;
    await this.preview(connectionId, input.database, definition);

    const now = new Date().toISOString();
    const query: SavedVisualQuery = {
      id: randomUUID(),
      connectionId,
      database: input.database,
      name: input.name.trim().slice(0, MAX_VISUAL_QUERY_NAME_LENGTH),
      definition,
      createdAt: now,
      updatedAt: now,
    };

    try {
      return this.saved.insert(query);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(NAME_CONFLICT_MESSAGE);
      }

      throw error;
    }
  }

  async update(
    connectionId: string,
    queryId: string,
    input: SavedVisualQueryUpdateInput,
  ): Promise<SavedVisualQuery> {
    const existing = this.#require(connectionId, queryId);
    await this.preview(connectionId, existing.database, input.definition);

    const updatedAt = new Date().toISOString();
    const name = input.name.trim().slice(0, MAX_VISUAL_QUERY_NAME_LENGTH);

    try {
      const changed = this.saved.update(queryId, {
        name,
        definition: input.definition,
        updatedAt,
      });

      if (!changed) {
        throw new NotFoundException(`Saved query ${queryId} was not found.`);
      }
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(NAME_CONFLICT_MESSAGE);
      }

      throw error;
    }

    return { ...existing, name, definition: input.definition, updatedAt };
  }

  duplicate(connectionId: string, queryId: string): SavedVisualQuery {
    const existing = this.#require(connectionId, queryId);
    const now = new Date().toISOString();
    const copy: SavedVisualQuery = {
      ...existing,
      id: randomUUID(),
      name: this.#availableName(connectionId, existing.database, existing.name),
      createdAt: now,
      updatedAt: now,
    };

    try {
      return this.saved.insert(copy);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(NAME_CONFLICT_MESSAGE);
      }

      throw error;
    }
  }

  delete(connectionId: string, queryId: string): void {
    this.#require(connectionId, queryId);

    if (!this.saved.delete(queryId)) {
      throw new NotFoundException(`Saved query ${queryId} was not found.`);
    }
  }

  #require(connectionId: string, queryId: string): SavedVisualQuery {
    const query = this.saved.find(queryId);

    if (!query || query.connectionId !== connectionId) {
      throw new NotFoundException(`Saved query ${queryId} was not found.`);
    }

    return query;
  }

  #availableName(connectionId: string, database: string, base: string): string {
    const names = new Set(
      this.saved
        .list({ connectionId, database })
        .map((query) => query.name.toLocaleLowerCase("en-US")),
    );
    const suffixBase = `${base} (copy)`;

    for (let index = 1; index <= 50; index += 1) {
      const suffix = index === 1 ? "" : ` ${index}`;
      const candidate = `${suffixBase}${suffix}`.slice(0, MAX_VISUAL_QUERY_NAME_LENGTH);

      if (!names.has(candidate.toLocaleLowerCase("en-US"))) {
        return candidate;
      }
    }

    throw new ConflictException("This query has too many copies. Rename one before duplicating.");
  }
}
