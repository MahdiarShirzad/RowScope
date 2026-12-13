import type { DataFilter, RelationColumn } from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  buildFilterCondition,
  buildOrderBy,
  buildRowsStatement,
  buildWhereClause,
  DataQueryError,
  escapeLikePattern,
  normalizeCell,
  quoteIdentifier,
  selectExpression,
  SqlParameters,
} from "./sql.js";

function column(overrides: Partial<RelationColumn> = {}): RelationColumn {
  return {
    name: "value",
    ordinalPosition: 1,
    dataType: "text",
    underlyingType: "text",
    typeName: "text",
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: true,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: false,
    ...overrides,
  };
}

function filter(overrides: Partial<DataFilter>): DataFilter {
  return { column: "value", operator: "eq", ...overrides };
}

describe("identifier and pattern quoting", () => {
  it("quotes identifiers and rejects NUL", () => {
    expect(quoteIdentifier("orders")).toBe('"orders"');
    expect(quoteIdentifier('weird"name')).toBe('"weird""name"');
    expect(quoteIdentifier("Mixed Case")).toBe('"Mixed Case"');
    expect(() => quoteIdentifier("")).toThrow(DataQueryError);
    expect(() => quoteIdentifier("a\0b")).toThrow(DataQueryError);
  });

  it("escapes LIKE wildcards without changing the literal text", () => {
    expect(escapeLikePattern("50%_done")).toBe("50\\%\\_done");
    expect(escapeLikePattern("a\\b")).toBe("a\\\\b");
  });
});

describe("filter SQL", () => {
  it("builds text filters with bound escape-aware patterns", () => {
    const params = new SqlParameters();
    const sql = buildFilterCondition(
      filter({ operator: "contains", value: "a%b" }),
      "text",
      params,
    );

    expect(sql).toBe("\"value\"::text ILIKE $1 ESCAPE '\\'");
    expect(params.values).toEqual(["%a\\%b%"]);
  });

  it("supports prefix, suffix, and negative text matching", () => {
    const params = new SqlParameters();

    expect(
      buildFilterCondition(filter({ operator: "starts_with", value: "ab" }), "text", params),
    ).toContain("ILIKE");
    expect(params.values).toEqual(["ab%"]);
    expect(
      buildFilterCondition(filter({ operator: "not_contains", value: "x" }), "text", params),
    ).toMatch(/^NOT \(/);
  });

  it("builds list, JSON, array, null, and empty predicates", () => {
    const params = new SqlParameters();

    expect(
      buildFilterCondition(filter({ operator: "in", value: ["1", "2"] }), "number", params),
    ).toBe('"value" = ANY($1)');
    expect(
      buildFilterCondition(filter({ operator: "json_contains", value: '{"a":1}' }), "json", params),
    ).toBe('("value")::jsonb @> $2::jsonb');
    expect(
      buildFilterCondition(filter({ operator: "array_contains", value: ["a"] }), "array", params),
    ).toBe('"value" @> $3');
    expect(buildFilterCondition(filter({ operator: "is_null" }), "text", params)).toBe(
      '"value" IS NULL',
    );
    expect(buildFilterCondition(filter({ operator: "is_empty" }), "array", params)).toBe(
      'cardinality("value") = 0',
    );
    expect(buildFilterCondition(filter({ operator: "is_not_empty" }), "text", params)).toBe(
      "\"value\" <> ''::text",
    );
    expect(params.values).toEqual([["1", "2"], '{"a":1}', ["a"]]);
  });

  it("rejects operators that do not match the column category", () => {
    expect(() =>
      buildFilterCondition(
        filter({ operator: "contains", value: "x" }),
        "number",
        new SqlParameters(),
      ),
    ).toThrow(DataQueryError);
    expect(() =>
      buildFilterCondition(filter({ operator: "gte", value: 1 }), "json", new SqlParameters()),
    ).toThrow(DataQueryError);
  });

  it("requires a value for value-based operators", () => {
    expect(() =>
      buildFilterCondition(filter({ operator: "eq" }), "text", new SqlParameters()),
    ).toThrow(/value is required/);
    expect(() =>
      buildFilterCondition(filter({ operator: "in", value: [] }), "text", new SqlParameters()),
    ).toThrow(/at least one/);
  });

  it("combines filters and search with AND or OR", () => {
    const text = column({ name: "note" });
    const id = column({ name: "id", typeName: "int4", dataType: "integer" });
    const entries = [
      {
        filter: filter({ column: "note", operator: "contains", value: "a" }),
        category: "text" as const,
      },
      { filter: filter({ column: "id", operator: "gte", value: 10 }), category: "number" as const },
    ];
    const params = new SqlParameters();
    const all = buildWhereClause(entries, { value: "abc", columns: [text, id] }, "all", params);

    expect(all).toMatch(/ WHERE .* AND .* AND \(/);
    expect(all).toContain('"note"::text ILIKE $3');
    expect(params.values[2]).toBe("%abc%");

    const any = buildWhereClause(entries, null, "any", new SqlParameters());

    expect(any).toMatch(/ WHERE .* OR /);
  });
});

describe("ORDER BY", () => {
  it("appends primary key columns as deterministic tie-breakers", () => {
    const result = buildOrderBy([{ column: "amount", direction: "desc" }], ["id"], "table");

    expect(result.sql).toBe('"amount" DESC, "id" ASC');
    expect(result.mode).toBe("primary_key");
    expect(result.stable).toBe(true);
    expect(result.tieBreakerColumns).toEqual(["id"]);
  });

  it("supports composite primary keys and avoids duplicate sort columns", () => {
    const result = buildOrderBy(
      [{ column: "line_no", direction: "asc" }],
      ["order_id", "line_no"],
      "table",
    );

    expect(result.sql).toBe('"line_no" ASC, "order_id" ASC');
    expect(result.tieBreakerColumns).toEqual(["order_id"]);
  });

  it("keeps primary-key ordering when the requested sort covers the key", () => {
    const result = buildOrderBy([{ column: "id", direction: "desc" }], ["id"], "table");

    expect(result.sql).toBe('"id" DESC');
    expect(result.mode).toBe("primary_key");
    expect(result.tieBreakerColumns).toEqual([]);
  });

  it("falls back to ctid for physical relations without a primary key", () => {
    const result = buildOrderBy([], [], "table");

    expect(result.sql).toBe("ctid ASC");
    expect(result.mode).toBe("physical");
    expect(result.stable).toBe(true);
  });

  it("does not promise stable pages for views without a key", () => {
    const result = buildOrderBy([{ column: "name", direction: "asc" }], [], "view");

    expect(result.mode).toBe("unstable");
    expect(result.stable).toBe(false);
  });
});

describe("SELECT expressions and normalization", () => {
  it("selects typed expressions instead of SELECT *", () => {
    expect(selectExpression(column({ name: "blob", typeName: "bytea" }))).toContain("octet_length");
    expect(selectExpression(column({ name: "blob", typeName: "bytea" }))).toContain(
      'CASE WHEN "blob" IS NULL THEN NULL ELSE',
    );
    expect(selectExpression(column({ name: "tags", typeName: "_text", isArray: true }))).toBe(
      'to_jsonb("tags") AS "tags"',
    );
    expect(selectExpression(column({ name: "created_at", typeName: "timestamptz" }))).toBe(
      '"created_at"::text AS "created_at"',
    );
    expect(selectExpression(column({ name: "payload", typeName: "jsonb" }))).toBe(
      '"payload"::text AS "payload"',
    );
    expect(selectExpression(column({ name: "id", typeName: "int8" }))).toBe('"id" AS "id"');
  });

  it("preserves big integers, precision, and special values", () => {
    expect(normalizeCell(9007199254740993n)).toBe("9007199254740993");
    expect(normalizeCell("12345678901234567890.1234")).toBe("12345678901234567890.1234");
    expect(normalizeCell(Number.NaN)).toBe("NaN");
    expect(normalizeCell(Number.POSITIVE_INFINITY)).toBe("Infinity");
    expect(normalizeCell(Buffer.from([1, 2, 3]))).toEqual({
      $type: "bytea",
      byteLength: 3,
      previewBase64: "AQID",
    });
    expect(normalizeCell([1n, null])).toEqual(["1", null]);
    expect(normalizeCell({ nested: { big: 2n } })).toEqual({ nested: { big: "2" } });
  });

  it("builds a bounded statement with only the requested columns", () => {
    const params = new SqlParameters();
    const whereSql = buildWhereClause(
      [{ filter: filter({ operator: "eq", value: "x" }), category: "text" }],
      null,
      "all",
      params,
    );
    const statement = buildRowsStatement({
      schema: "sales",
      relation: "orders",
      columns: [column({ name: "note" })],
      whereSql,
      orderSql: '"id" ASC',
      params,
      limit: 51,
      offset: 100,
    });

    expect(statement.text).toContain('FROM "sales"."orders"');
    expect(statement.text).toContain('"note" AS "note"');
    expect(statement.text).toContain('ORDER BY "id" ASC LIMIT $2 OFFSET $3');
    expect(statement.values).toEqual(["x", 51, 100]);
  });
});
