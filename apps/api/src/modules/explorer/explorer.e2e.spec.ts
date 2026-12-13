import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ConflictException, NotFoundException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  connectionDatabasesPath,
  databaseSchemasPath,
  relationStructurePath,
  schemaRelationsPath,
} from "@rowscope/shared-types";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";

import { ConnectionService } from "../connections/connections.service.js";
import { ConnectionPoolManager } from "../connections/pool-manager.js";
import { AppModule } from "../../app.module.js";

const connectionId = "3f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";

const databaseRow = {
  name: "app",
  owner: "postgres",
  encoding: "UTF8",
  collation: "en_US.UTF-8",
  size_bytes: "8192",
  allow_connections: true,
  is_template: false,
  is_system: false,
  can_connect: true,
};

class ScriptedPool {
  readonly queries: Array<{ sql: string; parameters?: unknown[] }> = [];

  constructor(private readonly handler: (sql: string, parameters?: unknown[]) => unknown[]) {}

  async query<T>(sql: string, parameters?: unknown[]): Promise<{ rows: T[] }> {
    this.queries.push({ sql, parameters });

    return { rows: this.handler(sql, parameters) as T[] };
  }
}

function catalogPool(): ScriptedPool {
  return new ScriptedPool((sql, parameters) => {
    if (sql.includes("FROM pg_database d")) {
      return [databaseRow];
    }

    if (sql.includes("FROM pg_namespace n") && sql.includes("n.nspname = $1")) {
      return [{ oid: "42" }];
    }

    if (sql.includes("FROM pg_namespace n")) {
      const includeSystem = parameters?.[0] === true;

      return [
        { name: "public", owner: "postgres", is_system: false },
        ...(includeSystem ? [{ name: "pg_catalog", owner: "postgres", is_system: true }] : []),
      ];
    }

    if (sql.includes("FROM pg_class c") && sql.includes("c.relname = $2")) {
      return [
        {
          oid: "42",
          schema: "app",
          name: "orders",
          kind: "table",
          owner: "postgres",
          estimated_rows: "7",
          total_size_bytes: "8192",
          comment: null,
          view_definition: null,
        },
      ];
    }

    if (sql.includes("FROM pg_class c")) {
      return [
        {
          name: "orders",
          kind: "table",
          owner: "postgres",
          estimated_rows: "7",
          total_size_bytes: "8192",
        },
      ];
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
      return [];
    }

    if (sql.includes("FROM pg_index ix")) {
      return [];
    }

    if (sql.includes("FROM pg_constraint con")) {
      return [];
    }

    return [];
  });
}

describe("database explorer API (e2e)", () => {
  let app: INestApplication;
  let dataDirectory: string;
  let pool: ScriptedPool;
  let active: boolean;
  let primary: Pool;

  const server = () => request(app.getHttpServer());

  beforeAll(async () => {
    dataDirectory = mkdtempSync(join(tmpdir(), "rowscope-explorer-"));
    process.env.ROWSCOPE_DATA_DIR = dataDirectory;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConnectionService)
      .useValue({
        requireActiveConfig: async () => {
          if (!active) {
            throw new ConflictException(
              "The connection is not active. Connect it before exploring its databases.",
            );
          }

          return {
            host: "127.0.0.1",
            port: 5432,
            database: "app",
            username: "postgres",
            sslMode: "disable",
            password: "secret",
          };
        },
      })
      .overrideProvider(ConnectionPoolManager)
      .useValue({
        getActivePrimaryPool: () => (active ? primary : undefined),
        getActiveDatabasePool: () => (active ? primary : undefined),
        getDatabasePool: async () => primary,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.ROWSCOPE_DATA_DIR;
    rmSync(dataDirectory, { recursive: true, force: true });
  });

  beforeEach(() => {
    active = true;
    pool = catalogPool();
    primary = pool as unknown as Pool;
  });

  it("lists databases from the active pool without caching", async () => {
    const response = await server().get(connectionDatabasesPath(connectionId)).expect(200);

    expect(response.body).toEqual([
      {
        name: "app",
        owner: "postgres",
        encoding: "UTF8",
        collation: "en_US.UTF-8",
        sizeBytes: 8192,
        allowConnections: true,
        isTemplate: false,
        isSystem: false,
        canConnect: true,
      },
    ]);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(response.body)).not.toContain("secret");
  });

  it("lists schemas with the requested system filter", async () => {
    const hidden = await server().get(databaseSchemasPath(connectionId, "warehouse")).expect(200);

    expect(hidden.body).toEqual([
      { name: "public", owner: "postgres", isSystem: false, isUserSchema: true },
    ]);
    expect(pool.queries.at(-1)?.parameters).toEqual([false]);

    await server()
      .get(`${databaseSchemasPath(connectionId, "warehouse")}?includeSystem=true`)
      .expect(200);
    expect(pool.queries.at(-1)?.parameters).toEqual([true]);
  });

  it("lists relations and returns a relation structure", async () => {
    const relationsResponse = await server()
      .get(schemaRelationsPath(connectionId, "warehouse", "app"))
      .expect(200);

    expect(relationsResponse.body).toEqual([
      {
        schema: "app",
        name: "orders",
        kind: "table",
        owner: "postgres",
        estimatedRows: 7,
        totalSizeBytes: 8192,
      },
    ]);

    const structureResponse = await server()
      .get(relationStructurePath(connectionId, "warehouse", "app", "orders"))
      .expect(200);

    expect(structureResponse.body).toMatchObject({
      schema: "app",
      name: "orders",
      kind: "table",
      primaryKey: { name: "orders_pkey", columns: ["id"] },
      foreignKeys: [],
      indexes: [],
      constraints: [],
    });
    expect(structureResponse.body.columns[0]).toMatchObject({ name: "id", isPrimaryKey: true });
  });

  it("rejects inactive connections with a sanitized conflict", async () => {
    active = false;

    const response = await server().get(connectionDatabasesPath(connectionId)).expect(409);

    expect(response.body).toMatchObject({ statusCode: 409, error: "Conflict" });
    expect(response.body.message).toContain("not active");
  });

  it("validates every path and query parameter", async () => {
    await server().get(connectionDatabasesPath("not-a-uuid")).expect(400);
    await server()
      .get(`${connectionDatabasesPath(connectionId)}?includeTemplates=1`)
      .expect(400);
    await server()
      .get(`${databaseSchemasPath(connectionId, "warehouse")}?includeSystem=yes`)
      .expect(400);
    await server()
      .get(databaseSchemasPath(connectionId, "x".repeat(513)))
      .expect(400);
  });

  it("returns 404 for missing schemas and relations", async () => {
    primary = new ScriptedPool((sql) => {
      if (sql.includes("FROM pg_database d")) {
        return [databaseRow];
      }

      return [];
    }) as unknown as Pool;

    const schemaResponse = await server()
      .get(schemaRelationsPath(connectionId, "warehouse", "missing"))
      .expect(404);

    expect(schemaResponse.body.message).toContain('Schema "missing" was not found');

    const relationResponse = await server()
      .get(relationStructurePath(connectionId, "warehouse", "app", "missing"))
      .expect(404);

    expect(relationResponse.body.message).toContain('Relation "app.missing" was not found');
  });

  it("reports a missing connection as 404", async () => {
    const missingId = "0b4b5f2c-7d8e-4a11-8f3c-1f7d3b1a2c90";
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConnectionService)
      .useValue({
        requireActiveConfig: async () => {
          throw new NotFoundException(`Connection ${missingId} was not found.`);
        },
      })
      .overrideProvider(ConnectionPoolManager)
      .useValue({
        getActivePrimaryPool: () => undefined,
        getActiveDatabasePool: () => undefined,
        getDatabasePool: async () => {
          throw new Error("unexpected");
        },
      })
      .compile();
    const missingApp = moduleRef.createNestApplication();
    missingApp.setGlobalPrefix("api");
    await missingApp.init();

    const response = await request(missingApp.getHttpServer())
      .get(connectionDatabasesPath(missingId))
      .expect(404);

    expect(response.body).toMatchObject({ statusCode: 404 });

    await missingApp.close();
  });

  it("keeps injected identifiers out of SQL text", async () => {
    const injected = "app'; DROP TABLE users; --";

    await server().get(databaseSchemasPath(connectionId, injected)).expect(200);

    for (const statement of pool.queries.map((entry) => entry.sql)) {
      expect(statement).not.toContain("DROP TABLE");
      expect(statement).not.toContain(injected);
    }

    const parameterRoutes = pool.queries.filter((entry) => entry.parameters?.includes(injected));

    expect(parameterRoutes.length).toBeGreaterThanOrEqual(1);
  });
});
