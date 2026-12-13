import { columnCategory, filterOperatorsFor, supportsTextSearch } from "@rowscope/shared-types";
import type { RelationColumn } from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  dataDeleteRequestSchema,
  dataInsertRequestSchema,
  dataRowsQuerySchema,
  dataRowsResponseSchema,
  dataUpdateRequestSchema,
} from "./data.js";

function column(overrides: Partial<RelationColumn> = {}): RelationColumn {
  return {
    name: "id",
    ordinalPosition: 1,
    dataType: "bigint",
    underlyingType: "bigint",
    typeName: "int8",
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: false,
    defaultValue: null,
    isIdentity: true,
    identityGeneration: "always",
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: true,
    ...overrides,
  };
}

describe("data browser column classification", () => {
  it("classifies built-in and custom PostgreSQL types", () => {
    expect(columnCategory(column({ typeName: "int4" }))).toBe("number");
    expect(columnCategory(column({ typeName: "int8" }))).toBe("bigint");
    expect(columnCategory(column({ typeName: "numeric" }))).toBe("numeric");
    expect(columnCategory(column({ typeName: "timestamptz" }))).toBe("timestamptz");
    expect(columnCategory(column({ typeName: "jsonb" }))).toBe("json");
    expect(columnCategory(column({ typeName: "bytea" }))).toBe("binary");
    expect(columnCategory(column({ typeName: "_text", isArray: true }))).toBe("array");
    expect(
      columnCategory(column({ typeName: "order_status", typeKind: "enum", typeSchema: "app" })),
    ).toBe("enum");
    expect(columnCategory(column({ typeName: "domain_type", typeKind: "domain" }))).toBe("other");
  });

  it("offers operators that match the column category", () => {
    expect(filterOperatorsFor("text")).toContain("contains");
    expect(filterOperatorsFor("json")).toEqual(["is_null", "is_not_null", "json_contains"]);
    expect(filterOperatorsFor("array")).toContain("array_contains");
    expect(filterOperatorsFor("number")).toContain("gte");
    expect(filterOperatorsFor("boolean")).not.toContain("contains");
    expect(filterOperatorsFor("binary")).not.toContain("in");
    expect(supportsTextSearch("text")).toBe(true);
    expect(supportsTextSearch("json")).toBe(false);
    expect(supportsTextSearch("binary")).toBe(false);
  });
});

describe("data rows query validation", () => {
  it("applies safe defaults", () => {
    expect(dataRowsQuerySchema.parse({})).toEqual({
      offset: 0,
      limit: 50,
      filterMatch: "all",
      count: "estimate",
    });
  });

  it("parses URL-encoded JSON parameters", () => {
    const parsed = dataRowsQuerySchema.parse({
      offset: "100",
      limit: "25",
      columns: JSON.stringify(["id", "name"]),
      sort: JSON.stringify([{ column: "name", direction: "desc" }]),
      filters: JSON.stringify([{ column: "name", operator: "contains", value: "ann" }]),
      filterMatch: "any",
      search: "hello",
      searchColumns: JSON.stringify(["name"]),
      count: "exact",
    });

    expect(parsed).toMatchObject({
      offset: 100,
      limit: 25,
      columns: ["id", "name"],
      sort: [{ column: "name", direction: "desc" }],
      filters: [{ column: "name", operator: "contains", value: "ann" }],
      filterMatch: "any",
      count: "exact",
    });
  });

  it("rejects invalid bounds, operators, and malformed JSON", () => {
    expect(dataRowsQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(dataRowsQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
    expect(dataRowsQuerySchema.safeParse({ offset: "-1" }).success).toBe(false);
    expect(
      dataRowsQuerySchema.safeParse({
        filters: JSON.stringify([{ column: "id", operator: "drop_table", value: "1" }]),
      }).success,
    ).toBe(false);
    expect(
      dataRowsQuerySchema.safeParse({
        filters: JSON.stringify([{ column: "id", operator: "eq", value: "1", extra: true }]),
      }).success,
    ).toBe(false);
    expect(dataRowsQuerySchema.safeParse({ sort: "{not json" }).success).toBe(false);
    expect(dataRowsQuerySchema.safeParse({ unknown: "true" }).success).toBe(false);
  });
});

describe("data rows response validation", () => {
  it("accepts nulls, JSON, arrays, and binary descriptors", () => {
    const response = {
      schema: "app",
      relation: "orders",
      kind: "table" as const,
      columns: [column()],
      rows: [
        {
          values: {
            id: "9007199254740993",
            meta: { nested: [1, "two", null] },
            tags: ["a", "b"],
            payload: { $type: "bytea", byteLength: 2048, previewBase64: "AAEC" },
            note: null,
          },
          version: "4812",
        },
      ],
      offset: 0,
      limit: 50,
      hasMore: false,
      total: { mode: "exact" as const, value: 1 },
      ordering: { mode: "primary_key" as const, stable: true, tieBreakerColumns: ["id"] },
      sort: [{ column: "id", direction: "asc" as const }],
      searchColumns: [],
      editing: {
        editable: true,
        reason: null,
        primaryKeyColumns: ["id"],
        updateColumns: ["note"],
        insertColumns: ["id", "note"],
      },
    };

    expect(dataRowsResponseSchema.parse(response)).toMatchObject({ relation: "orders" });
    expect(
      dataRowsResponseSchema.safeParse({
        ...response,
        total: { mode: "exact", value: -1 },
      }).success,
    ).toBe(false);
  });

  it("requires a row version and editing metadata", () => {
    expect(
      dataRowsResponseSchema.safeParse({
        schema: "app",
        relation: "orders",
        kind: "table",
        columns: [column()],
        rows: [{ values: { id: 1 } }],
        offset: 0,
        limit: 50,
        hasMore: false,
        total: null,
        ordering: { mode: "primary_key", stable: true, tieBreakerColumns: ["id"] },
        sort: [],
        searchColumns: [],
      }).success,
    ).toBe(false);
  });
});

describe("data mutation validation", () => {
  it("accepts omitted, null, scalar, and array values", () => {
    expect(
      dataInsertRequestSchema.parse({ values: { name: "x", note: null, tags: ["a"] } }),
    ).toEqual({ values: { name: "x", note: null, tags: ["a"] } });
    expect(dataInsertRequestSchema.safeParse({ values: {} }).success).toBe(true);
  });

  it("rejects objects, nested arrays, and unknown fields", () => {
    expect(dataInsertRequestSchema.safeParse({ values: { meta: { a: 1 } } }).success).toBe(false);
    expect(dataInsertRequestSchema.safeParse({ values: { meta: [[1]] } }).success).toBe(false);
    expect(dataInsertRequestSchema.safeParse({ values: {}, extra: true }).success).toBe(false);
  });

  it("requires a key, a change, and a numeric version for updates", () => {
    const valid = {
      primaryKey: { id: "1" },
      changes: { note: null },
      expectedVersion: "42",
    };

    expect(dataUpdateRequestSchema.parse(valid)).toEqual(valid);
    expect(dataUpdateRequestSchema.safeParse({ ...valid, changes: {} }).success).toBe(false);
    expect(dataUpdateRequestSchema.safeParse({ ...valid, expectedVersion: "abc" }).success).toBe(
      false,
    );
    expect(dataDeleteRequestSchema.safeParse({ ...valid }).success).toBe(false);
    expect(
      dataDeleteRequestSchema.safeParse({ primaryKey: valid.primaryKey, expectedVersion: "42" })
        .success,
    ).toBe(true);
  });
});
