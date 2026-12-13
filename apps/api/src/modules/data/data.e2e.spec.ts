import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ConflictException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { relationRowsPath } from "@rowscope/shared-types";
import request from "supertest";
import type { Pool, QueryResult } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module.js";
import { ConnectionService } from "../connections/connections.service.js";
import { ConnectionPoolManager } from "../connections/pool-manager.js";

const connectionId = "3f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";

const relationRow = {
  oid: "42",
  schema: "sales",
  name: "orders",
  kind: "table",
  owner: "postgres",
  estimated_rows: "1000",
  total_size_bytes: "8192",
  comment: null,
  view_definition: null,
};

const columnRows = [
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
  {
    name: "note",
    ordinal_position: 2,
    data_type: "text",
    underlying_type: "text",
    type_name: "text",
    type_schema: "pg_catalog",
    type_kind: "base",
    is_array: false,
    nullable: true,
    default_value: null,
    is_identity: false,
    identity_generation: null,
    is_generated: false,
    generated_kind: null,
    is_primary_key: false,
  },
];

const rowSample = { id: "9007199254740993", note: "hello" };

const databaseRow = {
  name: "rowscope_demo",
  owner: "postgres",
  encoding: "UTF8",
  collation: "en_US.UTF-8",
  size_bytes: "8192",
  allow_connections: true,
  is_template: false,
  is_system: false,
  can_connect: true,
};

class ScriptedClient {
  constructor(
    private readonly handler: (sql: string, params?: unknown[]) => unknown[],
    private readonly record: (sql: string, params?: unknown[]) => void,
    private readonly countRows: (sql: string) => number = () => 0,
  ) {}

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.record(sql, params);

    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SET LOCAL")) {
      return { rows: [] } as unknown as QueryResult;
    }

    const rows = this.handler(sql, params);

    return { rows, rowCount: this.countRows(sql) } as unknown as QueryResult;
  }

  release(): void {}
}

class ScriptedPool {
  readonly queries: Array<{ sql: string; params?: unknown[] }> = [];
  relationExists = true;
  relationKind = "table";
  rowExists = true;
  deletionSucceeds = true;
  mutationRows: unknown[] = [rowSample];

  #handler = (sql: string): unknown[] => {
    if (sql.startsWith("INSERT") || sql.startsWith("UPDATE")) {
      return this.mutationRows;
    }

    if (sql.startsWith("DELETE")) {
      return [];
    }

    if (sql.startsWith("SELECT 1 AS present")) {
      return this.rowExists ? [{ present: 1 }] : [];
    }

    if (sql.includes("FROM pg_database d")) {
      return [databaseRow];
    }

    if (sql.includes("has_table_privilege(c.oid, 'SELECT')")) {
      return this.relationExists ? [{ ...relationRow, kind: this.relationKind }] : [];
    }

    if (sql.includes("FROM pg_attribute a")) {
      return columnRows;
    }

    if (sql.includes("con.contype = 'p'")) {
      return [{ name: "orders_pkey", columns: ["id"] }];
    }

    if (sql.startsWith("SELECT count(*)")) {
      return [{ count: "120" }];
    }

    return [rowSample];
  };

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.queries.push({ sql, params });

    return { rows: this.#handler(sql) } as unknown as QueryResult;
  }

  async connect(): Promise<ScriptedClient> {
    return new ScriptedClient(
      this.#handler,
      (sql, params) => this.queries.push({ sql, params }),
      (sql) => (sql.startsWith("DELETE") ? (this.deletionSucceeds ? 1 : 0) : 0),
    );
  }
}

describe("data browser API (e2e)", () => {
  let app: INestApplication;
  let dataDirectory: string;
  let pool: ScriptedPool;
  let active: boolean;

  const server = () => request(app.getHttpServer());
  const rowsPath = () => relationRowsPath(connectionId, "rowscope_demo", "sales", "orders");

  beforeAll(async () => {
    dataDirectory = mkdtempSync(join(tmpdir(), "rowscope-data-"));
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
            database: "rowscope_demo",
            username: "postgres",
            sslMode: "disable",
            password: "secret",
          };
        },
      })
      .overrideProvider(ConnectionPoolManager)
      .useValue({
        getActivePrimaryPool: () => (active ? (pool as unknown as Pool) : undefined),
        getActiveDatabasePool: () => (active ? (pool as unknown as Pool) : undefined),
        getDatabasePool: async () => pool as unknown as Pool,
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
    pool = new ScriptedPool();
  });

  it("returns a schema-valid page of rows", async () => {
    const response = await server().get(`${rowsPath()}?offset=10&limit=25&count=exact`).expect(200);

    expect(response.body).toMatchObject({
      schema: "sales",
      relation: "orders",
      kind: "table",
      offset: 10,
      limit: 25,
      hasMore: false,
      total: { mode: "exact", value: 120 },
      ordering: { mode: "primary_key", stable: true },
    });
    expect(response.body.rows).toEqual([{ values: rowSample, version: null }]);
    expect(response.body.columns.map((column: { name: string }) => column.name)).toEqual([
      "id",
      "note",
    ]);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(response.body)).not.toContain("secret");
  });

  it("returns catalog estimates without counting", async () => {
    const response = await server().get(rowsPath()).expect(200);

    expect(response.body.total).toEqual({ mode: "estimated", value: 1000 });
    expect(pool.queries.some((entry) => entry.sql.startsWith("SELECT count(*)"))).toBe(false);
  });

  it("validates bounds, JSON parameters, and unknown fields", async () => {
    await server().get(`${rowsPath()}?limit=201`).expect(400);
    await server().get(`${rowsPath()}?limit=0`).expect(400);
    await server().get(`${rowsPath()}?offset=-1`).expect(400);
    await server().get(`${rowsPath()}?sort=not-json`).expect(400);
    await server()
      .get(`${rowsPath()}?filters=${encodeURIComponent('[{"column":"id"}]')}`)
      .expect(400);
    await server()
      .get(`${rowsPath()}?filters=${encodeURIComponent("[]")}&extra=1`)
      .expect(400);
    await server().get(`${rowsPath()}?count=sometimes`).expect(400);
    await server()
      .get(relationRowsPath("not-a-uuid", "rowscope_demo", "sales", "orders"))
      .expect(400);
  });

  it("keeps injected values and columns out of SQL", async () => {
    const injected = "x%' OR 1=1; DROP TABLE users; --";
    const response = await server()
      .get(
        `${rowsPath()}?search=${encodeURIComponent(injected)}&filters=${encodeURIComponent(
          JSON.stringify([{ column: "note", operator: "contains", value: injected }]),
        )}`,
      )
      .expect(200);

    expect(response.body.rows).toHaveLength(1);

    for (const statement of pool.queries.map((entry) => entry.sql)) {
      expect(statement).not.toContain("DROP TABLE");
      expect(statement).not.toContain("OR 1=1");
      expect(statement).not.toContain(injected);
    }

    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery).toBeDefined();
    expect(
      rowQuery?.params?.some((value) => typeof value === "string" && value.includes("\\%")),
    ).toBe(true);

    await server()
      .get(
        `${rowsPath()}?filters=${encodeURIComponent(
          JSON.stringify([{ column: 'id"; DROP TABLE users; --', operator: "eq", value: "1" }]),
        )}`,
      )
      .expect(400);

    expect(pool.queries.every((entry) => !entry.sql.includes("DROP TABLE"))).toBe(true);
  });

  it("returns 404 for missing relations and 409 when disconnected", async () => {
    pool.relationExists = false;

    await server().get(rowsPath()).expect(404);

    active = false;

    await server().get(rowsPath()).expect(409);
  });

  it("inserts a record and omits defaulted columns", async () => {
    const response = await server()
      .post(rowsPath())
      .send({ values: { note: "new" } })
      .expect(201);

    expect(response.body.row.values).toEqual(rowSample);
    expect(response.body.editing.editable).toBe(true);

    const insert = pool.queries.find((entry) => entry.sql.startsWith("INSERT"));

    expect(insert?.sql.split(" RETURNING ")[0]).toContain('("note")');
    expect(insert?.sql.split(" RETURNING ")[0]).not.toContain('"id"');
    expect(insert?.params).toEqual(["new"]);
  });

  it("updates a record by primary key and version", async () => {
    const response = await server()
      .patch(rowsPath())
      .send({
        primaryKey: { id: "9007199254740993" },
        changes: { note: "changed" },
        expectedVersion: "700",
      })
      .expect(200);

    expect(response.body.row.values.note).toBe("hello");

    const update = pool.queries.find((entry) => entry.sql.startsWith("UPDATE"));

    expect(update?.sql).toContain('WHERE "id" = $2 AND xmin::text = $3');
    expect(update?.params).toEqual(["changed", "9007199254740993", "700"]);
  });

  it("returns 409 for a stale version and 404 for a missing row", async () => {
    pool.mutationRows = [];

    await server()
      .patch(rowsPath())
      .send({ primaryKey: { id: "1" }, changes: { note: "x" }, expectedVersion: "700" })
      .expect(409);

    pool.rowExists = false;

    await server()
      .patch(rowsPath())
      .send({ primaryKey: { id: "1" }, changes: { note: "x" }, expectedVersion: "700" })
      .expect(404);
  });

  it("deletes a record and reports a stale delete as a conflict", async () => {
    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id: "1" }, expectedVersion: "700" })
      .expect(200);

    pool.deletionSucceeds = false;
    pool.rowExists = true;

    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id: "1" }, expectedVersion: "700" })
      .expect(409);
  });

  it("rejects invalid mutation payloads and read-only relations", async () => {
    await server()
      .post(rowsPath())
      .send({ values: { id: "1" } })
      .expect(400);
    await server()
      .post(rowsPath())
      .send({ values: { missing: "1" } })
      .expect(400);
    await server()
      .post(rowsPath())
      .send({ values: { note: 5 } })
      .expect(400);
    await server()
      .patch(rowsPath())
      .send({ primaryKey: { id: "1" }, changes: {} })
      .expect(400);
    await server()
      .patch(rowsPath())
      .send({ primaryKey: {}, changes: { note: "x" } })
      .expect(400);
    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id: "1" }, expectedVersion: "not a version" })
      .expect(400);

    pool.relationKind = "view";

    await server()
      .post(rowsPath())
      .send({ values: { note: "x" } })
      .expect(400);
  });

  it("does not expose raw database errors or credentials", async () => {
    const response = await server().get(rowsPath()).expect(200);

    expect(JSON.stringify(response.body)).not.toContain("secret");
    expect(JSON.stringify(response.body)).not.toContain("SELECT");
  });
});
