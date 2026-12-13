import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { BadGatewayException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

import { ConnectionAttemptError } from "../connections/connection-errors.js";
import type { ResolvedConnectionConfig } from "../connections/connection-config.js";
import type { ConnectionService } from "../connections/connections.service.js";
import type { ConnectionPoolManager } from "../connections/pool-manager.js";
import { ExplorerService } from "./explorer.service.js";

type QueryHandler = (sql: string, parameters?: unknown[]) => unknown[];

class ScriptedPool {
  readonly queries: Array<{ sql: string; parameters?: unknown[] }> = [];

  constructor(private handler: QueryHandler) {}

  async query<T>(sql: string, parameters?: unknown[]): Promise<{ rows: T[] }> {
    this.queries.push({ sql, parameters });

    return { rows: this.handler(sql, parameters) as T[] };
  }
}

const config: ResolvedConnectionConfig = {
  host: "127.0.0.1",
  port: 5432,
  database: "app",
  username: "postgres",
  sslMode: "disable",
  password: "secret",
};

const connectionId = "8a2eef51-2f0b-4d6e-9a02-4d7c6d5f0a11";

class FakeConnections {
  active = true;

  readonly requireActiveConfig = vi.fn(async (): Promise<ResolvedConnectionConfig> => {
    if (!this.active) {
      throw new ConflictException("The connection is not active.");
    }

    return config;
  });
}

class FakePools {
  primary: Pool | undefined;
  readonly targets = new Map<string, Pool>();
  readonly getDatabasePool = vi.fn(
    async (_connectionId: string, _config: ResolvedConnectionConfig, database: string) => {
      if (database === config.database) {
        if (!this.primary) {
          throw new Error("missing primary pool");
        }

        return this.primary;
      }

      const pool = this.targets.get(database);

      if (!pool) {
        throw new ConnectionAttemptError("Connection refused.");
      }

      return pool;
    },
  );

  getActivePrimaryPool(): Pool | undefined {
    return this.primary;
  }

  getActiveDatabasePool(_connectionId: string, database: string): Pool | undefined {
    return database === config.database ? this.primary : this.targets.get(database);
  }
}

const databaseRow = {
  name: "app",
  owner: "postgres",
  encoding: "UTF8",
  collation: "en_US.UTF-8",
  size_bytes: "4096",
  allow_connections: true,
  is_template: false,
  is_system: false,
  can_connect: true,
};

const relationRow = {
  oid: "42",
  schema: "app",
  name: "orders",
  kind: "table" as const,
  owner: "postgres",
  estimated_rows: "7",
  total_size_bytes: "8192",
  comment: null,
  view_definition: null,
};

function structurePool(): ScriptedPool {
  return new ScriptedPool((sql) => {
    if (sql.includes("FROM pg_database d")) {
      return [databaseRow];
    }

    if (sql.includes("FROM pg_class c") && sql.includes("c.relname = $2")) {
      return [relationRow];
    }

    if (sql.includes("FROM pg_namespace n") && sql.includes("n.nspname = $1")) {
      return [{ oid: "42" }];
    }

    if (sql.includes("FROM pg_attribute a")) {
      return [
        {
          name: "id",
          ordinal_position: 1,
          data_type: "bigint",
          underlying_type: "bigint",
          type_name: "int8",
          type_schema: "pg_catalog",
          type_kind: "base",
          is_array: false,
          nullable: false,
          default_value: null,
          is_identity: true,
          identity_generation: "always",
          is_generated: false,
          generated_kind: null,
          is_primary_key: true,
        },
      ];
    }

    if (sql.includes("con.contype = 'p'")) {
      return [{ name: "orders_pkey", columns: ["id"] }];
    }

    if (sql.includes("con.contype = 'f'")) {
      return [
        {
          name: "orders_customer_fk",
          source_schema: "app",
          source_relation: "orders",
          source_columns: ["customer_id"],
          referenced_schema: "app",
          referenced_relation: "customers",
          referenced_columns: ["id"],
          on_update: "cascade",
          on_delete: "restrict",
          match_type: "simple",
          deferrable: false,
          initially_deferred: false,
          definition: "FOREIGN KEY ...",
        },
      ];
    }

    if (sql.includes("FROM pg_index ix")) {
      return [
        {
          name: "orders_pkey",
          method: "btree",
          is_unique: true,
          is_primary: true,
          columns: [{ name: "id", expression: null, ordinalPosition: 1 }],
          included_columns: [],
          predicate: null,
          definition: "CREATE UNIQUE INDEX ...",
        },
      ];
    }

    if (sql.includes("FROM pg_constraint con")) {
      return [
        {
          name: "orders_pkey",
          type: "primary_key",
          columns: ["id"],
          definition: "PRIMARY KEY (id)",
          deferrable: false,
          initially_deferred: false,
          validated: true,
          referenced_schema: null,
          referenced_relation: null,
          referenced_columns: [],
        },
      ];
    }

    return [];
  });
}

function createService(pool: Pool, connections = new FakeConnections(), pools = new FakePools()) {
  const service = new ExplorerService(
    connections as unknown as ConnectionService,
    pools as unknown as ConnectionPoolManager,
  );

  return { service, connections, pools, pool };
}

describe("ExplorerService", () => {
  let connections: FakeConnections;
  let pools: FakePools;

  beforeEach(() => {
    connections = new FakeConnections();
    pools = new FakePools();
  });

  it("lists databases through the active primary pool", async () => {
    const pool = new ScriptedPool(() => [databaseRow]);
    pools.primary = pool as unknown as Pool;

    const { service } = createService(pool as unknown as Pool, connections, pools);
    const databases = await service.databases(connectionId, false);

    expect(databases).toEqual([
      expect.objectContaining({ name: "app", sizeBytes: 4096, canConnect: true }),
    ]);
    expect(pool.queries[0]?.parameters).toEqual([false]);
    expect(connections.requireActiveConfig).not.toHaveBeenCalled();
  });

  it("rejects metadata requests on an inactive connection", async () => {
    connections.active = false;

    const { service } = createService(
      new ScriptedPool(() => []) as unknown as Pool,
      connections,
      pools,
    );

    await expect(service.databases(connectionId, false)).rejects.toBeInstanceOf(ConflictException);
  });

  it("acquires a database-specific pool and passes system flags as parameters", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool(() => [
      {
        name: "app",
        owner: "postgres",
        is_system: false,
      },
    ]);
    pools.primary = primary as unknown as Pool;
    pools.targets.set("analytics", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);
    const schemas = await service.schemas(connectionId, "analytics", true);

    expect(schemas).toEqual([
      { name: "app", owner: "postgres", isSystem: false, isUserSchema: true },
    ]);
    expect(target.queries[0]?.parameters).toEqual([true]);
    expect(pools.getDatabasePool).not.toHaveBeenCalled();
  });

  it("creates a target pool when it has not been opened yet", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool(() => []);
    pools.primary = primary as unknown as Pool;
    pools.getDatabasePool.mockImplementationOnce(async () => target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);

    await expect(service.schemas(connectionId, "warehouse", false)).resolves.toEqual([]);
    expect(pools.getDatabasePool).toHaveBeenCalledWith(connectionId, config, "warehouse");
    expect(pools.getDatabasePool.mock.calls[0]?.[2]).toBe("warehouse");
  });

  it("returns 404 for a missing target database", async () => {
    const primary = new ScriptedPool((sql) => (sql.includes("WHERE d.datname = $1") ? [] : []));
    pools.primary = primary as unknown as Pool;

    const { service } = createService(primary as unknown as Pool, connections, pools);

    await expect(service.schemas(connectionId, "missing", false)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("returns 409 when a target database disallows connections", async () => {
    const primary = new ScriptedPool(() => [
      { ...databaseRow, name: "locked", allow_connections: false },
    ]);
    pools.primary = primary as unknown as Pool;

    const { service } = createService(primary as unknown as Pool, connections, pools);

    await expect(service.schemas(connectionId, "locked", false)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("returns 404 for a missing schema and skips relation listing", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool(() => []);
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);

    await expect(service.relations(connectionId, "warehouse", "missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(target.queries).toHaveLength(1);
    expect(target.queries[0]?.parameters).toEqual(["missing"]);
  });

  it("lists relations with the resolved schema oid", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool((sql) => {
      if (sql.includes("FROM pg_namespace n")) {
        return [{ oid: "77" }];
      }

      return [
        {
          name: "orders",
          kind: "table",
          owner: "postgres",
          estimated_rows: "12",
          total_size_bytes: "16384",
        },
      ];
    });
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);
    const relations = await service.relations(connectionId, "warehouse", "app");

    expect(relations).toEqual([
      {
        schema: "app",
        name: "orders",
        kind: "table",
        owner: "postgres",
        estimatedRows: 12,
        totalSizeBytes: 16_384,
      },
    ]);
    expect(target.queries[1]?.parameters).toEqual(["77"]);
  });

  it("returns 404 for a missing relation", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool(() => []);
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);

    await expect(
      service.structure(connectionId, "warehouse", "app", "missing"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("assembles columns, keys, indexes, and constraints for a relation", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = structurePool();
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);
    const structure = await service.structure(connectionId, "warehouse", "app", "orders");

    expect(structure).toMatchObject({
      schema: "app",
      name: "orders",
      kind: "table",
      estimatedRows: 7,
      primaryKey: { name: "orders_pkey", columns: ["id"] },
      foreignKeys: [{ referencedRelation: "customers", onUpdate: "cascade" }],
      indexes: [{ name: "orders_pkey", primary: true }],
      constraints: [{ type: "primary_key", columns: ["id"] }],
    });
    expect(structure.columns[0]).toMatchObject({
      name: "id",
      identityGeneration: "always",
      isPrimaryKey: true,
    });
  });

  it("maps permission and pool failures to sanitized API errors", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool(() => {
      throw Object.assign(new Error("permission denied for schema app"), { code: "42501" });
    });
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);

    const permissionError = await service
      .relations(connectionId, "warehouse", "app")
      .catch((error: unknown) => error);

    expect(permissionError).toBeInstanceOf(ForbiddenException);
    expect((permissionError as Error).message).not.toContain("permission denied for schema app");

    const failing = new FakePools();
    failing.primary = primary as unknown as Pool;
    const failingService = new ExplorerService(
      connections as unknown as ConnectionService,
      failing as unknown as ConnectionPoolManager,
    );

    await expect(failingService.schemas(connectionId, "offline", false)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it("passes untrusted identifiers as bound parameters, never as SQL", async () => {
    const primary = new ScriptedPool(() => [databaseRow]);
    const target = new ScriptedPool((sql) => {
      if (sql.includes("FROM pg_namespace n")) {
        return [{ oid: "9" }];
      }

      return [];
    });
    pools.primary = primary as unknown as Pool;
    pools.targets.set("warehouse", target as unknown as Pool);

    const { service } = createService(primary as unknown as Pool, connections, pools);
    const injected = "app'; DROP TABLE users; --";

    await service.relations(connectionId, "warehouse", injected);

    for (const statement of [
      ...primary.queries.map((entry) => entry.sql),
      ...target.queries.map((entry) => entry.sql),
    ]) {
      expect(statement).not.toContain("DROP TABLE");
      expect(statement).not.toContain(injected);
    }

    expect(target.queries[0]?.parameters).toEqual([injected]);
  });
});
