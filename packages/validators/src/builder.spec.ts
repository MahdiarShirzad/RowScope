import type { VisualQueryDefinition } from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  MAX_VISUAL_SOURCES,
  savedVisualQueryCreateSchema,
  visualQueryDefinitionSchema,
  visualQueryExecuteRequestSchema,
} from "./builder.js";

const sourceOneId = "11111111-1111-4111-8111-111111111111";
const sourceTwoId = "22222222-2222-4222-8222-222222222222";

function definition(overrides: Partial<VisualQueryDefinition> = {}): VisualQueryDefinition {
  return {
    version: 1,
    sources: [
      {
        id: sourceOneId,
        schema: "public",
        relation: "customers",
        alias: "c",
        position: { x: 0, y: 0 },
      },
    ],
    select: [
      {
        kind: "column",
        id: "33333333-3333-4333-8333-333333333333",
        column: { sourceId: sourceOneId, column: "id" },
        alias: null,
      },
    ],
    joins: [],
    where: {
      kind: "group",
      id: "44444444-4444-4444-8444-444444444444",
      combinator: "and",
      children: [],
    },
    groupBy: [],
    having: [],
    orderBy: [],
    limit: null,
    offset: null,
    ...overrides,
  };
}

function withSecondSource(): VisualQueryDefinition {
  return definition({
    sources: [
      {
        id: sourceOneId,
        schema: "public",
        relation: "customers",
        alias: "c",
        position: { x: 0, y: 0 },
      },
      {
        id: sourceTwoId,
        schema: "public",
        relation: "orders",
        alias: "o",
        position: { x: 300, y: 0 },
      },
    ],
    joins: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        type: "inner",
        leftSourceId: sourceOneId,
        rightSourceId: sourceTwoId,
        conditions: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            left: { sourceId: sourceOneId, column: "id" },
            right: { sourceId: sourceTwoId, column: "customer_id" },
            operator: "eq",
          },
        ],
      },
    ],
  });
}

describe("visualQueryDefinitionSchema", () => {
  it("accepts a valid one-table definition", () => {
    expect(visualQueryDefinitionSchema.safeParse(definition()).success).toBe(true);
  });

  it("accepts every join type and condition operator", () => {
    for (const type of ["inner", "left", "right", "full", "cross"] as const) {
      const query = withSecondSource();

      query.joins[0]!.type = type;

      if (type === "cross") {
        query.joins[0]!.conditions = [];
      }

      expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(true);
    }

    for (const operator of ["eq", "neq", "lt", "lte", "gt", "gte"] as const) {
      const query = withSecondSource();

      query.joins[0]!.conditions[0]!.operator = operator;
      expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(true);
    }
  });

  it("accepts nested filter groups and all operators", () => {
    const query = definition({
      where: {
        kind: "group",
        id: "44444444-4444-4444-8444-444444444444",
        combinator: "and",
        children: [
          {
            kind: "condition",
            id: "77777777-7777-4777-8777-777777777777",
            column: { sourceId: sourceOneId, column: "id" },
            operator: "between",
            value: 1,
            values: [],
            upperValue: 9,
          },
          {
            kind: "group",
            id: "88888888-8888-4888-8888-888888888888",
            combinator: "or",
            children: [
              {
                kind: "condition",
                id: "99999999-9999-4999-8999-999999999999",
                column: { sourceId: sourceOneId, column: "name" },
                operator: "ilike",
                value: "%a%",
                values: [],
                upperValue: null,
              },
              {
                kind: "condition",
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                column: { sourceId: sourceOneId, column: "status" },
                operator: "in",
                value: null,
                values: ["new", "paid"],
                upperValue: null,
              },
            ],
          },
        ],
      },
    });

    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(true);
  });

  it("rejects missing filter values and empty IN lists", () => {
    const query = definition();

    query.where.children = [
      {
        kind: "condition",
        id: "77777777-7777-4777-8777-777777777777",
        column: { sourceId: sourceOneId, column: "id" },
        operator: "eq",
        value: null,
        values: [],
        upperValue: null,
      },
    ];

    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);

    query.where.children = [
      {
        kind: "condition",
        id: "77777777-7777-4777-8777-777777777777",
        column: { sourceId: sourceOneId, column: "id" },
        operator: "in",
        value: null,
        values: [],
        upperValue: null,
      },
    ];
    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);
  });

  it("rejects a table that is not joined", () => {
    const query = withSecondSource();

    query.joins = [];
    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);
  });

  it("rejects ambiguous join order and duplicate tables", () => {
    const query = withSecondSource();

    query.joins[0]!.leftSourceId = sourceTwoId;
    query.joins[0]!.rightSourceId = sourceOneId;
    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);

    const duplicate = withSecondSource();

    duplicate.sources[1]!.schema = "public";
    duplicate.sources[1]!.relation = "customers";
    duplicate.sources[1]!.alias = "c2";
    expect(visualQueryDefinitionSchema.safeParse(duplicate).success).toBe(false);
  });

  it("rejects CROSS JOIN conditions and missing join conditions", () => {
    const cross = withSecondSource();

    cross.joins[0]!.type = "cross";
    expect(visualQueryDefinitionSchema.safeParse(cross).success).toBe(false);

    const missing = withSecondSource();

    missing.joins[0]!.conditions = [];
    expect(visualQueryDefinitionSchema.safeParse(missing).success).toBe(false);
  });

  it("rejects a join column from the wrong side", () => {
    const query = withSecondSource();

    query.joins[0]!.conditions[0]!.left.sourceId = sourceTwoId;
    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);
  });

  it("rejects duplicate output aliases and duplicate source aliases", () => {
    const query = definition({
      select: [
        {
          kind: "column",
          id: "33333333-3333-4333-8333-333333333333",
          column: { sourceId: sourceOneId, column: "id" },
          alias: "value",
        },
        {
          kind: "column",
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          column: { sourceId: sourceOneId, column: "name" },
          alias: "value",
        },
      ],
    });

    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);

    const sources = withSecondSource();

    sources.sources[1]!.alias = "c";
    expect(visualQueryDefinitionSchema.safeParse(sources).success).toBe(false);
  });

  it("rejects too many tables and invalid pagination", () => {
    const many = definition({
      sources: Array.from({ length: MAX_VISUAL_SOURCES + 1 }, (_, index) => ({
        id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
        schema: "public",
        relation: `table_${index}`,
        alias: null,
        position: { x: index * 10, y: 0 },
      })),
    });

    expect(visualQueryDefinitionSchema.safeParse(many).success).toBe(false);
    expect(visualQueryDefinitionSchema.safeParse(definition({ limit: 0 })).success).toBe(false);
    expect(visualQueryDefinitionSchema.safeParse(definition({ offset: -1 })).success).toBe(false);
  });

  it("rejects unknown properties and bad aggregate shapes", () => {
    expect(visualQueryDefinitionSchema.safeParse({ ...definition(), extra: true }).success).toBe(
      false,
    );

    const query = definition({
      select: [
        {
          kind: "aggregate",
          id: "33333333-3333-4333-8333-333333333333",
          aggregate: { function: "sum", sourceId: sourceOneId, column: null },
          alias: null,
        },
      ],
    });

    expect(visualQueryDefinitionSchema.safeParse(query).success).toBe(false);
  });

  it("validates execution requests and saved query payloads", () => {
    expect(
      visualQueryExecuteRequestSchema.safeParse({
        executionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        query: definition(),
      }).success,
    ).toBe(true);

    expect(
      visualQueryExecuteRequestSchema.safeParse({
        executionId: "not-a-uuid",
        query: definition(),
      }).success,
    ).toBe(false);

    expect(
      savedVisualQueryCreateSchema.safeParse({
        name: "Customer totals",
        database: "app",
        definition: withSecondSource(),
      }).success,
    ).toBe(true);

    expect(
      savedVisualQueryCreateSchema.safeParse({
        name: "   ",
        database: "app",
        definition: definition(),
      }).success,
    ).toBe(false);

    expect(
      savedVisualQueryCreateSchema.safeParse({
        name: "Leak",
        database: "app",
        definition: definition(),
        password: "secret",
      }).success,
    ).toBe(false);
  });
});
