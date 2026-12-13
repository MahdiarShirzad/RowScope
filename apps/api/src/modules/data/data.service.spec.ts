import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { dataRowsQuerySchema } from "@rowscope/validators";
import type { Pool, QueryResult } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ExplorerService } from "../explorer/explorer.service.js";
import { DataService } from "./data.service.js";

interface RecordedQuery {
  sql: string;
  params?: unknown[];
}

type RowHandler = (sql: string, params?: unknown[]) => unknown[];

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
    name: "amount",
    ordinal_position: 2,
    data_type: "numeric(12,2)",
    underlying_type: "numeric",
    type_name: "numeric",
    type_schema: "pg_catalog",
    type_kind: "base",
    is_array: false,
    nullable: false,
    default_value: "0",
    is_identity: false,
    identity_generation: null,
    is_generated: false,
    generated_kind: null,
    is_primary_key: false,
  },
  {
    name: "note",
    ordinal_position: 3,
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
  {
    name: "active",
    ordinal_position: 4,
    data_type: "boolean",
    underlying_type: "boolean",
    type_name: "bool",
    type_schema: "pg_catalog",
    type_kind: "base",
    is_array: false,
    nullable: false,
    default_value: "false",
    is_identity: false,
    identity_generation: null,
    is_generated: false,
    generated_kind: null,
    is_primary_key: false,
  },
  {
    name: "payload",
    ordinal_position: 5,
    data_type: "jsonb",
    underlying_type: "jsonb",
    type_name: "jsonb",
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
  {
    name: "tags",
    ordinal_position: 6,
    data_type: "text[]",
    underlying_type: "text[]",
    type_name: "_text",
    type_schema: "pg_catalog",
    type_kind: "base",
    is_array: true,
    nullable: false,
    default_value: "{}",
    is_identity: false,
    identity_generation: null,
    is_generated: false,
    generated_kind: null,
    is_primary_key: false,
  },
  {
    name: "blob",
    ordinal_position: 7,
    data_type: "bytea",
    underlying_type: "bytea",
    type_name: "bytea",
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
  {
    name: "created_at",
    ordinal_position: 8,
    data_type: "timestamp with time zone",
    underlying_type: "timestamp with time zone",
    type_name: "timestamptz",
    type_schema: "pg_catalog",
    type_kind: "base",
    is_array: false,
    nullable: false,
    default_value: "now()",
    is_identity: false,
    identity_generation: null,
    is_generated: false,
    generated_kind: null,
    is_primary_key: false,
  },
];

const rowSample = {
  id: "9007199254740993",
  amount: "12345678901234567890.1234",
  note: "",
  active: false,
  payload: '{"big": 9007199254740993}',
  tags: ["a", "b"],
  blob: { $type: "bytea", byteLength: 2048, previewBase64: "AAEC" },
  created_at: "2026-01-02 03:04:05+00",
};

class FakeClient {
  released = false;

  constructor(
    private readonly handler: RowHandler,
    private readonly record: (query: RecordedQuery) => void,
  ) {}

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.record({ sql, params });

    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SET LOCAL")) {
      return { rows: [] } as unknown as QueryResult;
    }

    return { rows: this.handler(sql, params) } as unknown as QueryResult;
  }

  release(): void {
    this.released = true;
  }
}

class FakePool {
  readonly queries: RecordedQuery[] = [];
  countFails = false;
  countValue = "123";
  readonly clients: FakeClient[] = [];

  constructor(
    private readonly rowHandler: RowHandler,
    private readonly relation: unknown[] = [relationRow],
    private readonly primaryKey: unknown[] = [{ name: "orders_pkey", columns: ["id"] }],
    private readonly columns: unknown[] = columnRows,
  ) {}

  #handler: RowHandler = (sql, params) => {
    if (sql.includes("has_table_privilege(c.oid, 'SELECT')")) {
      return this.relation;
    }

    if (sql.includes("FROM pg_attribute a")) {
      return this.columns;
    }

    if (sql.includes("con.contype = 'p'")) {
      return this.primaryKey;
    }

    if (sql.startsWith("SELECT count(*)")) {
      if (this.countFails) {
        throw Object.assign(new Error("canceling statement due to statement timeout"), {
          code: "57014",
        });
      }

      return [{ count: this.countValue }];
    }

    return this.rowHandler(sql, params);
  };

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.queries.push({ sql, params });

    return { rows: this.#handler(sql, params) } as unknown as QueryResult;
  }

  async connect(): Promise<FakeClient> {
    const client = new FakeClient(this.#handler, (query) => this.queries.push(query));
    this.clients.push(client);

    return client;
  }
}

function createService(pool: FakePool) {
  const explorer = {
    requireTargetPool: vi.fn(async () => pool as unknown as Pool),
  };

  return {
    service: new DataService(explorer as unknown as ExplorerService),
    explorer: explorer.requireTargetPool,
  };
}

function query(overrides: Record<string, unknown> = {}) {
  return dataRowsQuerySchema.parse(overrides);
}

const connectionId = "3f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";

describe("DataService", () => {
  let pool: FakePool;

  beforeEach(() => {
    pool = new FakePool(() => [rowSample]);
  });

  it("returns a bounded page of normalized rows", async () => {
    pool = new FakePool(() => [rowSample, { ...rowSample, id: "2" }, { ...rowSample, id: "3" }]);
    const { service } = createService(pool);

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ limit: "2" }),
    );

    expect(result.rows).toHaveLength(2);
    expect(result.hasMore).toBe(true);
    expect(result.columns).toHaveLength(8);
    expect(result.rows[0]?.values).toEqual(rowSample);

    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery?.sql).not.toContain("*");
    expect(rowQuery?.sql).toContain('FROM "sales"."orders"');
    expect(rowQuery?.sql).toContain('ORDER BY "id" ASC');
    expect(rowQuery?.params?.slice(-2)).toEqual([3, 0]);
  });

  it("returns only requested columns and keeps the catalog order", async () => {
    const { service } = createService(pool);

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ columns: JSON.stringify(["note", "id"]) }),
    );

    expect(result.columns.map((column) => column.name)).toEqual(["id", "note"]);
    expect(result.rows[0]?.values).toEqual({ id: rowSample.id, note: "" });

    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery?.sql).toContain('"id" AS "id"');
    expect(rowQuery?.sql).not.toContain('"amount"');
  });

  it("handles empty relations and the last page", async () => {
    pool = new FakePool(() => []);
    const { service } = createService(pool);

    const empty = await service.rows(connectionId, "app", "sales", "orders", query({}));

    expect(empty.rows).toEqual([]);
    expect(empty.hasMore).toBe(false);

    const lastPage = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ offset: "100", limit: "50" }),
    );
    const rowQuery = pool.queries.filter((entry) => entry.sql.includes("LIMIT")).at(-1);

    expect(lastPage.offset).toBe(100);
    expect(rowQuery?.params?.slice(-2)).toEqual([51, 100]);
  });

  it("sorts by requested columns and appends the primary key", async () => {
    const { service } = createService(pool);

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ sort: JSON.stringify([{ column: "amount", direction: "desc" }]) }),
    );
    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery?.sql).toContain('ORDER BY "amount" DESC, "id" ASC');
    expect(result.ordering).toEqual({
      mode: "primary_key",
      stable: true,
      tieBreakerColumns: ["id"],
    });
    expect(result.sort).toEqual([
      { column: "amount", direction: "desc" },
      { column: "id", direction: "asc" },
    ]);
  });

  it("supports composite primary keys and physical fallback without a key", async () => {
    pool = new FakePool(
      () => [rowSample],
      [relationRow],
      [{ name: "items_pkey", columns: ["order_id", "line_no"] }],
    );
    const { service } = createService(pool);

    await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ sort: JSON.stringify([{ column: "id", direction: "asc" }]) }),
    );

    expect(
      pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'))?.sql,
    ).toContain('ORDER BY "id" ASC, "order_id" ASC, "line_no" ASC');

    const physical = new FakePool(() => [rowSample], [relationRow], []);
    const physicalService = createService(physical).service;

    const result = await physicalService.rows(connectionId, "app", "sales", "orders", query({}));

    expect(
      physical.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'))?.sql,
    ).toContain("ORDER BY ctid ASC");
    expect(result.ordering.mode).toBe("physical");
  });

  it("reports unstable ordering for views without a key", async () => {
    const view = { ...relationRow, kind: "view" };
    pool = new FakePool(() => [rowSample], [view], []);
    const { service } = createService(pool);

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ sort: JSON.stringify([{ column: "note", direction: "asc" }]) }),
    );
    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(result.ordering.stable).toBe(false);
    expect(result.ordering.mode).toBe("unstable");
    expect(rowQuery?.sql).not.toContain("ctid");
  });

  it("builds parameterized filters and search with AND or OR", async () => {
    const { service } = createService(pool);
    const injected = "x%' OR 1=1 --";

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({
        filters: JSON.stringify([
          { column: "note", operator: "contains", value: injected },
          { column: "amount", operator: "gte", value: "10" },
        ]),
        filterMatch: "any",
        search: "ann",
      }),
    );
    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery?.sql).not.toContain("OR 1=1");
    expect(rowQuery?.sql).toContain(" OR ");
    expect(rowQuery?.params).toContain(`%${injected.replace(/%/g, "\\%")}%`);
    expect(rowQuery?.params).toContain("%ann%");
    expect(rowQuery?.sql).toContain('"note"::text ILIKE');
    expect(result.searchColumns).toEqual(["note"]);
  });

  it("supports filters on JSON, arrays, and null values", async () => {
    const { service } = createService(pool);

    await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({
        filters: JSON.stringify([
          { column: "payload", operator: "json_contains", value: '{"a":1}' },
          { column: "tags", operator: "array_contains", value: ["a"] },
          { column: "note", operator: "is_null" },
        ]),
      }),
    );
    const rowQuery = pool.queries.find((entry) => entry.sql.includes('FROM "sales"."orders"'));

    expect(rowQuery?.sql).toContain("::jsonb @>");
    expect(rowQuery?.sql).toContain('"tags" @>');
    expect(rowQuery?.sql).toContain('"note" IS NULL');
  });

  it("validates columns, operators, and filter values", async () => {
    const { service } = createService(pool);
    const call = (overrides: Record<string, unknown>) =>
      service.rows(connectionId, "app", "sales", "orders", query(overrides));

    await expect(call({ columns: JSON.stringify(["missing"]) })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      call({ sort: JSON.stringify([{ column: "missing", direction: "asc" }]) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call({ filters: JSON.stringify([{ column: "missing", operator: "eq", value: "1" }]) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call({ filters: JSON.stringify([{ column: "amount", operator: "contains", value: "x" }]) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call({
        filters: JSON.stringify([{ column: "payload", operator: "json_contains", value: "{oops" }]),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call({
        filters: JSON.stringify([{ column: "note", operator: "in", value: [] }]),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      call({ search: "x", searchColumns: JSON.stringify(["active"]) }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("returns an exact count only when requested and keeps it separate", async () => {
    pool = new FakePool(() => [rowSample]);
    pool.countValue = "120";
    const { service } = createService(pool);

    const estimate = await service.rows(connectionId, "app", "sales", "orders", query({}));

    expect(estimate.total).toEqual({ mode: "estimated", value: 1000 });
    expect(pool.queries.some((entry) => entry.sql.startsWith("SELECT count(*)"))).toBe(false);

    const filtered = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ filters: JSON.stringify([{ column: "note", operator: "eq", value: "x" }]) }),
    );

    expect(filtered.total).toBeNull();

    const exact = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ count: "exact" }),
    );
    const countQuery = pool.queries.find((entry) => entry.sql.startsWith("SELECT count(*)"));

    expect(exact.total).toEqual({ mode: "exact", value: 120 });
    expect(countQuery?.sql).toContain('FROM "sales"."orders"');
    expect(countQuery?.params).toEqual([]);
  });

  it("counts with predicate values only, never paging parameters", async () => {
    pool = new FakePool(() => [rowSample]);
    const { service } = createService(pool);

    await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({
        count: "exact",
        limit: 25,
        offset: 50,
        filters: JSON.stringify([{ column: "note", operator: "eq", value: "x" }]),
      }),
    );

    const countQuery = pool.queries.find((entry) => entry.sql.startsWith("SELECT count(*)"));

    expect(countQuery?.sql).toContain('WHERE ("note" = $1)');
    expect(countQuery?.params).toEqual(["x"]);
  });

  it("does not fail browsing when an exact count times out", async () => {
    pool = new FakePool(() => [rowSample]);
    pool.countFails = true;
    const { service } = createService(pool);

    const result = await service.rows(
      connectionId,
      "app",
      "sales",
      "orders",
      query({ count: "exact" }),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.total).toBeNull();
  });

  it("returns 404 for a missing relation and 403 for missing SELECT permission", async () => {
    const missing = new FakePool(() => [rowSample], []);
    const missingService = createService(missing).service;

    await expect(
      missingService.rows(connectionId, "app", "sales", "orders", query({})),
    ).rejects.toBeInstanceOf(NotFoundException);

    const forbidden = new FakePool(() => {
      throw Object.assign(new Error("permission denied for table orders"), { code: "42501" });
    });
    const forbiddenService = createService(forbidden).service;
    const error = await forbiddenService
      .rows(connectionId, "app", "sales", "orders", query({}))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).not.toContain("permission denied for table orders");
  });

  it("propagates disconnected connection errors", async () => {
    const service = new DataService({
      requireTargetPool: vi.fn(async () => {
        throw new ConflictException("The connection is not active.");
      }),
    } as unknown as ExplorerService);

    await expect(
      service.rows(connectionId, "app", "sales", "orders", query({})),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("maps invalid filter values from PostgreSQL to a safe 400", async () => {
    pool = new FakePool(() => {
      throw Object.assign(new Error('invalid input syntax for type integer: "abc"'), {
        code: "22P02",
      });
    });
    const { service } = createService(pool);

    const error = await service
      .rows(
        connectionId,
        "app",
        "sales",
        "orders",
        query({ filters: JSON.stringify([{ column: "amount", operator: "eq", value: "abc" }]) }),
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).not.toContain("invalid input syntax");
  });
});
