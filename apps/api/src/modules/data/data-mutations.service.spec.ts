import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { DataInsertRequest, DataUpdateRequest } from "@rowscope/shared-types";
import type { Pool, QueryResult } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ExplorerService } from "../explorer/explorer.service.js";
import { DataMutationsService } from "./data-mutations.service.js";

interface RecordedQuery {
  sql: string;
  params?: unknown[];
}

interface CatalogColumn {
  name: string;
  data_type: string;
  type_name: string;
  is_array?: boolean;
  nullable?: boolean;
  default_value?: string | null;
  is_identity?: boolean;
  identity_generation?: "always" | "by default" | null;
  is_generated?: boolean;
  is_primary_key?: boolean;
}

function catalogColumn(overrides: CatalogColumn): Record<string, unknown> {
  return {
    ordinal_position: 1,
    underlying_type: overrides.data_type,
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
    ...overrides,
  };
}

const columns = [
  catalogColumn({
    name: "id",
    data_type: "bigint",
    type_name: "int8",
    nullable: false,
    is_identity: true,
    identity_generation: "always",
    is_primary_key: true,
  }),
  catalogColumn({
    name: "amount",
    data_type: "numeric(12,2)",
    type_name: "numeric",
    nullable: false,
    default_value: "0",
  }),
  catalogColumn({ name: "note", data_type: "text", type_name: "text" }),
  catalogColumn({
    name: "active",
    data_type: "boolean",
    type_name: "bool",
    nullable: false,
    default_value: "false",
  }),
  catalogColumn({ name: "payload", data_type: "jsonb", type_name: "jsonb" }),
  catalogColumn({
    name: "tags",
    data_type: "text[]",
    type_name: "_text",
    is_array: true,
    default_value: "{}",
  }),
  catalogColumn({ name: "blob", data_type: "bytea", type_name: "bytea" }),
  catalogColumn({
    name: "created_at",
    data_type: "timestamp with time zone",
    type_name: "timestamptz",
    nullable: false,
    default_value: "now()",
  }),
  catalogColumn({
    name: "total",
    data_type: "numeric",
    type_name: "numeric",
    is_generated: true,
    default_value: null,
  }),
];

type MutationResult = { rows: unknown[]; rowCount?: number };

class FakePool {
  readonly queries: RecordedQuery[] = [];
  relationRows: unknown[] = [
    {
      oid: "42",
      schema: "sales",
      name: "orders",
      kind: "table",
      owner: "postgres",
      estimated_rows: "10",
      total_size_bytes: "8192",
      comment: null,
      view_definition: null,
    },
  ];
  columnRows: unknown[] = columns;
  keyColumns = ["id"];
  exists = true;
  mutationHandler: (sql: string, params?: unknown[]) => MutationResult = () => ({
    rows: [],
    rowCount: 0,
  });
  mutationError: unknown = null;
  readonly clients: Array<{ released: boolean; queries: RecordedQuery[] }> = [];

  #handler = (sql: string, params?: unknown[]): MutationResult => {
    if (sql.includes("has_table_privilege(c.oid, 'SELECT')")) {
      return { rows: this.relationRows };
    }

    if (sql.includes("FROM pg_attribute a")) {
      return { rows: this.columnRows };
    }

    if (sql.includes("con.contype = 'p'")) {
      return {
        rows: this.keyColumns.length > 0 ? [{ name: "orders_pkey", columns: this.keyColumns }] : [],
      };
    }

    if (sql.startsWith("SELECT 1 AS present")) {
      return { rows: this.exists ? [{ present: 1 }] : [] };
    }

    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) {
      if (this.mutationError) {
        throw this.mutationError;
      }

      return this.mutationHandler(sql, params);
    }

    return { rows: [] };
  };

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.queries.push({ sql, params });

    return this.#handler(sql, params) as unknown as QueryResult;
  }

  async connect() {
    const client = {
      released: false,
      queries: [] as RecordedQuery[],
      query: async (sql: string, params?: unknown[]) => {
        client.queries.push({ sql, params });
        this.queries.push({ sql, params });

        if (
          sql === "BEGIN" ||
          sql === "COMMIT" ||
          sql === "ROLLBACK" ||
          sql.startsWith("SET LOCAL")
        ) {
          return { rows: [] } as unknown as QueryResult;
        }

        return this.#handler(sql, params) as unknown as QueryResult;
      },
      release: () => {
        client.released = true;
      },
    };

    this.clients.push(client);

    return client;
  }
}

function createService(pool: FakePool) {
  const explorer = {
    requireTargetPool: vi.fn(async () => pool as unknown as Pool),
  } as unknown as ExplorerService;

  return new DataMutationsService(explorer);
}

function returnedRow(values: Record<string, unknown>, version = "700") {
  return { ...values, __rowscope_version: version };
}

const connectionId = "11111111-1111-4111-8111-111111111111";

describe("DataMutationsService insert", () => {
  let pool: FakePool;

  beforeEach(() => {
    pool = new FakePool();
  });

  it("inserts only provided columns and returns the inserted record", async () => {
    pool.mutationHandler = (sql) => {
      const statement = sql.split(" RETURNING ")[0]!;

      expect(statement).toContain('INSERT INTO "sales"."orders"');
      expect(statement).toContain('("amount", "note")');
      expect(statement).not.toContain('"created_at"');
      expect(statement).not.toContain('"id"');

      return { rows: [returnedRow({ id: "5", amount: "12.5", note: null })], rowCount: 1 };
    };

    const result = await createService(pool).insert(connectionId, "app", "sales", "orders", {
      values: { amount: "12.50", note: null },
    });

    expect(result.row.values).toMatchObject({ id: "5", amount: "12.5", note: null });
    expect(result.row.version).toBe("700");
    expect(result.editing).toMatchObject({
      editable: true,
      primaryKeyColumns: ["id"],
    });
    expect(result.editing.insertColumns).not.toContain("id");
    expect(result.editing.insertColumns).not.toContain("total");
    expect(result.editing.insertColumns).not.toContain("blob");
  });

  it("uses DEFAULT VALUES when every column is omitted", async () => {
    pool.mutationHandler = (sql) => {
      expect(sql).toContain("DEFAULT VALUES");

      return { rows: [returnedRow({ id: "6" })], rowCount: 1 };
    };

    const result = await createService(pool).insert(connectionId, "app", "sales", "orders", {
      values: {},
    });

    expect(result.row.values.id).toBe("6");
  });

  it("rejects generated, identity, and binary columns", async () => {
    const service = createService(pool);

    await expect(
      service.insert(connectionId, "app", "sales", "orders", {
        values: { total: "10" },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.insert(connectionId, "app", "sales", "orders", { values: { id: "10" } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.insert(connectionId, "app", "sales", "orders", { values: { blob: "abc" } }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects NULL for a required column and invalid JSON before SQL runs", async () => {
    const service = createService(pool);

    await expect(
      service.insert(connectionId, "app", "sales", "orders", {
        values: { amount: null },
      }),
    ).rejects.toThrow(/cannot be NULL/);
    await expect(
      service.insert(connectionId, "app", "sales", "orders", {
        values: { payload: "{not json" },
      }),
    ).rejects.toThrow(/not valid/);
    expect(pool.queries.some((entry) => entry.sql.startsWith("INSERT"))).toBe(false);
  });

  it("preserves bigint and high-precision numeric values as strings", async () => {
    pool.mutationHandler = (sql, params) => {
      expect(sql).toContain('"note"');
      expect(params).toContain("9007199254740993");
      expect(params).toContain("12345678901234567890.1234");

      return { rows: [returnedRow({ id: "9" })], rowCount: 1 };
    };

    await createService(pool).insert(connectionId, "app", "sales", "orders", {
      values: { note: "9007199254740993", amount: "12345678901234567890.1234" },
    });
  });

  it("passes arrays as bound parameters", async () => {
    let captured: unknown[] | undefined;
    pool.mutationHandler = (sql, params) => {
      expect(sql).toContain('"tags"');
      captured = params;

      return { rows: [returnedRow({ id: "9" })], rowCount: 1 };
    };

    await createService(pool).insert(connectionId, "app", "sales", "orders", {
      values: { tags: ["a", "b"] },
    });

    expect(captured).toContainEqual(["a", "b"]);
  });

  it("binds malicious values instead of placing them in SQL", async () => {
    pool.mutationHandler = (sql, params) => {
      expect(sql).not.toContain("DROP TABLE");
      expect(params).toContain("', 'x'); DROP TABLE orders; --");

      return { rows: [returnedRow({ id: "9" })], rowCount: 1 };
    };

    const request = {
      values: { note: "', 'x'); DROP TABLE orders; --" },
    } satisfies DataInsertRequest;

    await createService(pool).insert(connectionId, "app", "sales", "orders", request);
  });
});

describe("DataMutationsService update", () => {
  let pool: FakePool;

  beforeEach(() => {
    pool = new FakePool();
  });

  function request(overrides: Partial<DataUpdateRequest> = {}): DataUpdateRequest {
    return {
      primaryKey: { id: "5" },
      changes: { note: "changed" },
      expectedVersion: "700",
      ...overrides,
    };
  }

  it("updates only included columns and includes the version in the WHERE clause", async () => {
    pool.mutationHandler = (sql, params) => {
      expect(sql).toMatch(
        /^UPDATE "sales"\."orders" SET "note" = \$1 WHERE "id" = \$2 AND xmin::text = \$3/,
      );
      expect(sql).not.toContain('SET "amount"');
      expect(params).toEqual(["changed", "5", "700"]);

      return { rows: [returnedRow({ id: "5", note: "changed" })], rowCount: 1 };
    };

    const result = await createService(pool).update(
      connectionId,
      "app",
      "sales",
      "orders",
      request(),
    );

    expect(result.row.values.note).toBe("changed");
    expect(result.row.version).toBe("700");
  });

  it("does not update columns that were not sent", async () => {
    const exhaustive = request({ changes: { note: "x" } });
    pool.mutationHandler = (sql) => {
      expect(sql).not.toContain('SET "active"');
      expect(sql).not.toContain('SET "payload"');

      return { rows: [returnedRow({ id: "5" })], rowCount: 1 };
    };

    await createService(pool).update(connectionId, "app", "sales", "orders", exhaustive);
  });

  it("rejects primary key, generated, identity, and binary changes", async () => {
    const service = createService(pool);

    const attempts: Array<Record<string, string>> = [
      { id: "6" },
      { total: "10" },
      { id: "6", note: "x" },
      { blob: "x" },
    ];

    for (const changes of attempts) {
      await expect(
        service.update(connectionId, "app", "sales", "orders", request({ changes })),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it("rejects an incomplete or extra primary key", async () => {
    const service = createService(pool);

    await expect(
      service.update(connectionId, "app", "sales", "orders", request({ primaryKey: {} })),
    ).rejects.toThrow(/required/);
    await expect(
      service.update(connectionId, "app", "sales", "orders", {
        ...request(),
        primaryKey: { id: "5", other: "1" } as DataUpdateRequest["primaryKey"],
      }),
    ).rejects.toThrow(/not part of/);
  });

  it("reports a conflict when the row exists with another version", async () => {
    pool.mutationHandler = () => ({ rows: [], rowCount: 0 });
    pool.exists = true;

    await expect(
      createService(pool).update(connectionId, "app", "sales", "orders", request()),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("reports a missing row when it no longer exists", async () => {
    pool.mutationHandler = () => ({ rows: [], rowCount: 0 });
    pool.exists = false;

    await expect(
      createService(pool).update(connectionId, "app", "sales", "orders", request()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("supports a composite primary key in deterministic order", async () => {
    pool.keyColumns = ["tenant_id", "id"];
    pool.columnRows = [
      catalogColumn({
        name: "tenant_id",
        data_type: "integer",
        type_name: "int4",
        nullable: false,
        is_primary_key: true,
      }),
      catalogColumn({
        name: "id",
        data_type: "integer",
        type_name: "int4",
        nullable: false,
        is_primary_key: true,
      }),
      catalogColumn({ name: "note", data_type: "text", type_name: "text" }),
    ];
    let capturedSql = "";
    let capturedParams: unknown[] | undefined;
    pool.mutationHandler = (sql, params) => {
      capturedSql = sql;
      capturedParams = params;

      return { rows: [returnedRow({ tenant_id: 7, id: 5, note: "changed" })], rowCount: 1 };
    };

    await createService(pool).update(connectionId, "app", "sales", "orders", {
      primaryKey: { id: "5", tenant_id: "7" },
      changes: { note: "changed" },
      expectedVersion: "700",
    });

    expect(capturedSql).toContain('WHERE "tenant_id" = $2 AND "id" = $3 AND xmin::text = $4');
    expect(capturedParams).toEqual(["changed", 7, 5, "700"]);
  });
});

describe("DataMutationsService delete", () => {
  let pool: FakePool;

  beforeEach(() => {
    pool = new FakePool();
  });

  const request = { primaryKey: { id: "5" }, expectedVersion: "700" };

  it("deletes by primary key and version", async () => {
    pool.mutationHandler = (sql, params) => {
      expect(sql).toMatch(/^DELETE FROM "sales"\."orders" WHERE "id" = \$1 AND xmin::text = \$2/);
      expect(params).toEqual(["5", "700"]);

      return { rows: [], rowCount: 1 };
    };

    await expect(
      createService(pool).delete(connectionId, "app", "sales", "orders", request),
    ).resolves.toEqual({ deleted: true });
  });

  it("reports a conflict instead of deleting a changed row", async () => {
    pool.mutationHandler = () => ({ rows: [], rowCount: 0 });
    pool.exists = true;

    await expect(
      createService(pool).delete(connectionId, "app", "sales", "orders", request),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("reports a missing row", async () => {
    pool.mutationHandler = () => ({ rows: [], rowCount: 0 });
    pool.exists = false;

    await expect(
      createService(pool).delete(connectionId, "app", "sales", "orders", request),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("DataMutationsService eligibility and errors", () => {
  let pool: FakePool;

  beforeEach(() => {
    pool = new FakePool();
  });

  it("rejects views, materialized views, and tables without a primary key", async () => {
    pool.relationRows = [{ ...(pool.relationRows[0] as object), kind: "view" }];
    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} }),
    ).rejects.toThrow(/read-only/);

    pool.relationRows = [{ ...(pool.relationRows[0] as object), kind: "table" }];
    pool.keyColumns = [];
    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} }),
    ).rejects.toThrow(/no primary key/);
  });

  it("returns 404 for a missing relation", async () => {
    pool.relationRows = [];

    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("maps unique, foreign-key, not-null, and check errors to safe messages", async () => {
    const cases = [
      [{ code: "23505", constraint: "orders_note_key" }, /unique value/],
      [{ code: "23503", constraint: "orders_customer_fk" }, /foreign-key/],
      [{ code: "23502", column: "amount" }, /"amount"/],
      [{ code: "23514", constraint: "orders_positive" }, /check constraint/],
    ] as const;

    for (const [error, message] of cases) {
      pool = new FakePool();
      pool.mutationError = Object.assign(new Error("raw driver text"), error);

      await expect(
        createService(pool).insert(connectionId, "app", "sales", "orders", {
          values: { note: "x" },
        }),
      ).rejects.toThrow(message);
    }
  });

  it("maps permission errors to 403 and serialization errors to 409", async () => {
    pool.mutationError = Object.assign(new Error("permission denied for table orders"), {
      code: "42501",
    });

    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    pool = new FakePool();
    pool.mutationError = Object.assign(new Error("could not serialize"), { code: "40001" });

    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("rolls back and releases the client when a mutation fails", async () => {
    pool.mutationError = Object.assign(new Error("boom"), { code: "XX000" });

    await expect(
      createService(pool).insert(connectionId, "app", "sales", "orders", {
        values: { note: "x" },
      }),
    ).rejects.toThrow(/Could not save/);

    const client = pool.clients[0]!;

    expect(client.queries.map((entry) => entry.sql)).toEqual(
      expect.arrayContaining(["BEGIN", "ROLLBACK"]),
    );
    expect(client.queries.some((entry) => entry.sql === "COMMIT")).toBe(false);
    expect(client.released).toBe(true);
  });

  it("commits and releases the client on success", async () => {
    pool.mutationHandler = () => ({ rows: [returnedRow({ id: "1" })], rowCount: 1 });

    await createService(pool).insert(connectionId, "app", "sales", "orders", { values: {} });

    const client = pool.clients[0]!;

    expect(client.queries.map((entry) => entry.sql)).toEqual(
      expect.arrayContaining(["BEGIN", "COMMIT"]),
    );
    expect(client.released).toBe(true);
  });
});
