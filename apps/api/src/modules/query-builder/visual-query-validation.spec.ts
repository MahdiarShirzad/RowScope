import type { RelationColumn, VisualQueryDefinition } from "@rowscope/shared-types";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import type { QueryBuilderSource } from "../explorer/explorer.service.js";
import { validateVisualQueryMetadata } from "./visual-query-validation.js";

const customersId = "11111111-1111-4111-8111-111111111111";
const ordersId = "22222222-2222-4222-8222-222222222222";

function column(name: string, dataType = "integer"): RelationColumn {
  return {
    name,
    ordinalPosition: 1,
    dataType,
    underlyingType: dataType,
    typeName: "int4",
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: true,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: name === "id",
  };
}

const metadata: QueryBuilderSource[] = [
  {
    schema: "public",
    relation: "customers",
    kind: "table",
    columns: [column("id"), column("name", "text")],
  },
  {
    schema: "public",
    relation: "orders",
    kind: "table",
    columns: [column("id"), column("customer_id")],
  },
];

function definition(): VisualQueryDefinition {
  return {
    version: 1,
    sources: [
      {
        id: customersId,
        schema: "public",
        relation: "customers",
        alias: "c",
        position: { x: 0, y: 0 },
      },
      {
        id: ordersId,
        schema: "public",
        relation: "orders",
        alias: "o",
        position: { x: 320, y: 0 },
      },
    ],
    select: [
      {
        kind: "column",
        id: "33333333-3333-4333-8333-333333333333",
        column: { sourceId: customersId, column: "id" },
        alias: null,
      },
    ],
    joins: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        type: "inner",
        leftSourceId: customersId,
        rightSourceId: ordersId,
        conditions: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            left: { sourceId: customersId, column: "id" },
            right: { sourceId: ordersId, column: "customer_id" },
            operator: "eq",
          },
        ],
      },
    ],
    where: {
      kind: "group",
      id: "66666666-6666-4666-8666-666666666666",
      combinator: "and",
      children: [
        {
          kind: "condition",
          id: "77777777-7777-4777-8777-777777777777",
          column: { sourceId: customersId, column: "name" },
          operator: "ilike",
          value: "%acme%",
          values: [],
          upperValue: null,
        },
      ],
    },
    groupBy: [{ sourceId: customersId, column: "id" }],
    having: [],
    orderBy: [],
    limit: 100,
    offset: null,
  };
}

describe("validateVisualQueryMetadata", () => {
  it("accepts a query whose tables and columns exist", () => {
    expect(() => validateVisualQueryMetadata(definition(), metadata)).not.toThrow();
  });

  it("rejects a table missing from metadata", () => {
    expect(() => validateVisualQueryMetadata(definition(), [metadata[0]!])).toThrow(
      /not available/,
    );
  });

  it("rejects a selected column that metadata does not have", () => {
    const query = definition();

    query.select[0] = {
      kind: "column",
      id: "33333333-3333-4333-8333-333333333333",
      column: { sourceId: customersId, column: "secret" },
      alias: null,
    };

    expect(() => validateVisualQueryMetadata(query, metadata)).toThrow(BadRequestException);
    expect(() => validateVisualQueryMetadata(query, metadata)).toThrow(/secret/);
  });

  it("rejects unknown columns in joins, filters, grouping, and sorting", () => {
    const join = definition();

    join.joins[0]!.conditions[0]!.right.column = "missing";
    expect(() => validateVisualQueryMetadata(join, metadata)).toThrow(/does not exist/);

    const filter = definition();

    filter.where.children = [
      {
        kind: "group",
        id: "88888888-8888-4888-8888-888888888888",
        combinator: "or",
        children: [
          {
            kind: "condition",
            id: "99999999-9999-4999-8999-999999999999",
            column: { sourceId: customersId, column: "missing" },
            operator: "eq",
            value: "x",
            values: [],
            upperValue: null,
          },
        ],
      },
    ];
    expect(() => validateVisualQueryMetadata(filter, metadata)).toThrow(/does not exist/);

    const grouping = definition();

    grouping.groupBy = [{ sourceId: customersId, column: "missing" }];
    expect(() => validateVisualQueryMetadata(grouping, metadata)).toThrow(/does not exist/);

    const sorting = definition();

    sorting.orderBy = [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "column",
        column: { sourceId: ordersId, column: "missing" },
        aggregate: null,
        direction: "asc",
        nulls: "default",
      },
    ];
    expect(() => validateVisualQueryMetadata(sorting, metadata)).toThrow(/does not exist/);
  });

  it("rejects unknown aggregate columns in HAVING and sorting", () => {
    const having = definition();

    having.having = [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        aggregate: { function: "count", sourceId: ordersId, column: "missing" },
        operator: "gt",
        value: 1,
        values: [],
        upperValue: null,
      },
    ];
    expect(() => validateVisualQueryMetadata(having, metadata)).toThrow(/does not exist/);

    const aggregate = definition();

    aggregate.select.push({
      kind: "aggregate",
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      aggregate: { function: "max", sourceId: ordersId, column: "missing" },
      alias: null,
    });
    expect(() => validateVisualQueryMetadata(aggregate, metadata)).toThrow(/does not exist/);
  });

  it("rejects a reference to a source that is no longer present", () => {
    const query = definition();

    query.where.children = [
      {
        kind: "condition",
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        column: { sourceId: "ffffffff-ffff-4fff-8fff-ffffffffffff", column: "id" },
        operator: "is_null",
        value: null,
        values: [],
        upperValue: null,
      },
    ];

    expect(() => validateVisualQueryMetadata(query, metadata)).toThrow(/not in the query/);
  });
});
