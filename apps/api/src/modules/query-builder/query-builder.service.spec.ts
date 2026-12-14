import type { SavedVisualQuery, VisualQueryDefinition } from "@rowscope/shared-types";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ExplorerService } from "../explorer/explorer.service.js";
import type { SqlExecutionService } from "../queries/sql-execution.service.js";
import { QueryBuilderService } from "./query-builder.service.js";
import type { SavedQueryRepository } from "./saved-query-repository.js";

const connectionId = "11111111-1111-4111-8111-111111111111";
const customersId = "22222222-2222-4222-8222-222222222222";
const ordersId = "33333333-3333-4333-8333-333333333333";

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
        id: "44444444-4444-4444-8444-444444444444",
        column: { sourceId: customersId, column: "id" },
        alias: null,
      },
      {
        kind: "aggregate",
        id: "55555555-5555-4555-8555-555555555555",
        aggregate: { function: "count", sourceId: null, column: null },
        alias: "orders",
      },
    ],
    joins: [
      {
        id: "66666666-6666-4666-8666-666666666666",
        type: "left",
        leftSourceId: customersId,
        rightSourceId: ordersId,
        conditions: [
          {
            id: "77777777-7777-4777-8777-777777777777",
            left: { sourceId: customersId, column: "id" },
            right: { sourceId: ordersId, column: "customer_id" },
            operator: "eq",
          },
        ],
      },
    ],
    where: {
      kind: "group",
      id: "88888888-8888-4888-8888-888888888888",
      combinator: "and",
      children: [
        {
          kind: "condition",
          id: "99999999-9999-4999-8999-999999999999",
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
    limit: 50,
    offset: 0,
  };
}

function savedQuery(overrides: Partial<SavedVisualQuery> = {}): SavedVisualQuery {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    connectionId,
    database: "app",
    name: "Customer orders",
    definition: definition(),
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const metadata = [
  {
    schema: "public",
    relation: "customers",
    kind: "table" as const,
    columns: [
      { name: "id", dataType: "integer", typeName: "int4", typeKind: "base" as const },
      { name: "name", dataType: "text", typeName: "text", typeKind: "base" as const },
    ],
  },
  {
    schema: "public",
    relation: "orders",
    kind: "table" as const,
    columns: [
      { name: "id", dataType: "integer", typeName: "int4", typeKind: "base" as const },
      {
        name: "customer_id",
        dataType: "integer",
        typeName: "int4",
        typeKind: "base" as const,
      },
    ],
  },
];

describe("QueryBuilderService", () => {
  let explorer: { queryBuilderSources: ReturnType<typeof vi.fn> };
  let execution: { execute: ReturnType<typeof vi.fn> };
  let saved: {
    list: ReturnType<typeof vi.fn>;
    find: ReturnType<typeof vi.fn>;
    insert: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let service: QueryBuilderService;

  beforeEach(() => {
    explorer = { queryBuilderSources: vi.fn().mockResolvedValue(metadata) };
    execution = {
      execute: vi.fn().mockResolvedValue({
        executionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        database: "app",
        status: "success",
        results: [],
        returnedRows: 0,
        truncated: false,
        durationMs: 4,
        transactionRolledBack: false,
      }),
    };
    saved = {
      list: vi.fn().mockReturnValue([savedQuery()]),
      find: vi.fn().mockReturnValue(savedQuery()),
      insert: vi.fn((query: SavedVisualQuery) => query),
      update: vi.fn().mockReturnValue(true),
      delete: vi.fn().mockReturnValue(true),
    };
    service = new QueryBuilderService(
      explorer as unknown as ExplorerService,
      execution as unknown as SqlExecutionService,
      saved as unknown as SavedQueryRepository,
    );
  });

  it("validates metadata and previews deterministic parameterized SQL", async () => {
    const preview = await service.preview(connectionId, "app", definition());

    expect(preview.sql).toContain('LEFT JOIN "public"."orders" AS "o"');
    expect(preview.sql).toContain('WHERE "c"."name" ILIKE $1');
    expect(preview.sql).toContain('GROUP BY "c"."id"');
    expect(preview.sql).toContain("LIMIT 50");
    expect(preview.parameters).toEqual(["%acme%"]);
    expect(explorer.queryBuilderSources).toHaveBeenCalledWith(connectionId, "app", [
      { schema: "public", relation: "customers" },
      { schema: "public", relation: "orders" },
    ]);
  });

  it("hands execution to the existing SQL execution service", async () => {
    const response = await service.execute(connectionId, "app", {
      executionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      query: definition(),
    });

    expect(response.execution.status).toBe("success");
    expect(execution.execute).toHaveBeenCalledWith(connectionId, "app", {
      executionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      sql: response.sql,
      parameters: ["%acme%"],
    });
    expect(response.parameters).toEqual(["%acme%"]);
  });

  it("rejects a table that metadata cannot resolve", async () => {
    explorer.queryBuilderSources.mockResolvedValue([metadata[0]]);

    await expect(service.preview(connectionId, "app", definition())).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("rejects unknown columns from every configuration area", async () => {
    const cases: Array<(query: VisualQueryDefinition) => void> = [
      (query) => {
        query.select[0] = {
          kind: "column",
          id: "44444444-4444-4444-8444-444444444444",
          column: { sourceId: customersId, column: "missing" },
          alias: null,
        };
      },
      (query) => {
        query.joins[0]!.conditions[0]!.right.column = "missing";
      },
      (query) => {
        query.where.children = [
          {
            kind: "condition",
            id: "99999999-9999-4999-8999-999999999999",
            column: { sourceId: customersId, column: "missing" },
            operator: "eq",
            value: "x",
            values: [],
            upperValue: null,
          },
        ];
      },
      (query) => {
        query.groupBy = [{ sourceId: customersId, column: "missing" }];
      },
      (query) => {
        query.orderBy = [
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            kind: "column",
            column: { sourceId: customersId, column: "missing" },
            aggregate: null,
            direction: "asc",
            nulls: "default",
          },
        ];
      },
    ];

    for (const mutate of cases) {
      const query = definition();

      mutate(query);
      const failure = service.preview(connectionId, "app", query);

      await expect(failure).rejects.toThrow(/does not exist/);
    }
  });

  it("rejects unknown HAVING and sort aggregate columns", async () => {
    const having = definition();

    having.having = [
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        aggregate: { function: "count", sourceId: ordersId, column: "missing" },
        operator: "gt",
        value: 1,
        values: [],
        upperValue: null,
      },
    ];
    await expect(service.preview(connectionId, "app", having)).rejects.toThrow(/does not exist/);

    const sort = definition();

    sort.orderBy = [
      {
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        kind: "aggregate",
        column: null,
        aggregate: { function: "max", sourceId: ordersId, column: "missing" },
        direction: "desc",
        nulls: "last",
      },
    ];
    await expect(service.preview(connectionId, "app", sort)).rejects.toThrow(/does not exist/);
  });

  it("creates, updates, duplicates, and deletes saved queries", async () => {
    const created = await service.create(connectionId, {
      name: "  Customer orders  ",
      database: "app",
      definition: definition(),
    });

    expect(created.name).toBe("Customer orders");
    expect(created.connectionId).toBe(connectionId);
    expect(saved.insert).toHaveBeenCalledWith(created);
    expect(JSON.stringify(created)).not.toContain("password");

    const updated = await service.update(connectionId, created.id, {
      name: "Renamed",
      definition: definition(),
    });

    expect(updated.name).toBe("Renamed");
    expect(saved.update).toHaveBeenCalledWith(created.id, {
      name: "Renamed",
      definition: expect.any(Object),
      updatedAt: expect.any(String),
    });

    saved.list.mockReturnValue([savedQuery({ id: created.id, name: "Renamed" })]);
    saved.find.mockReturnValue(savedQuery({ id: created.id, name: "Renamed" }));
    const copy = service.duplicate(connectionId, created.id);

    expect(copy.name).toBe("Renamed (copy)");
    expect(copy.id).not.toBe(created.id);
    expect(copy.definition).toEqual(definition());

    expect(service.list(connectionId, "app")).toHaveLength(1);
    expect(() => service.delete(connectionId, created.id)).not.toThrow();
  });

  it("returns not found for a query owned by another connection", async () => {
    saved.find.mockReturnValue(
      savedQuery({ connectionId: "ffffffff-ffff-4fff-8fff-ffffffffffff" }),
    );

    expect(() => service.duplicate(connectionId, savedQuery().id)).toThrow(NotFoundException);
    expect(() => service.delete(connectionId, savedQuery().id)).toThrow(NotFoundException);
    await expect(
      service.update(connectionId, savedQuery().id, {
        name: "Nope",
        definition: definition(),
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("maps a duplicate saved name to a conflict", async () => {
    saved.insert.mockImplementation(() => {
      throw Object.assign(new Error("UNIQUE constraint failed"), {
        code: "SQLITE_CONSTRAINT_UNIQUE",
      });
    });

    await expect(
      service.create(connectionId, {
        name: "Customer orders",
        database: "app",
        definition: definition(),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
