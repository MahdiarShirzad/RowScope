import { randomUUID } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type {
  SavedVisualQuery,
  VisualColumnRef,
  VisualFilterGroup,
  VisualJoinType,
  VisualQueryDefinition,
  VisualSelectItem,
} from "@rowscope/shared-types";
import { Pool as PgPool, type Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectionService } from "../connections/connections.service.js";
import type { ExplorerService } from "../explorer/explorer.service.js";
import type { QueryHistoryRepository } from "../queries/query-history-repository.js";
import { SqlExecutionService } from "../queries/sql-execution.service.js";
import { QueryBuilderService } from "./query-builder.service.js";
import type { SavedQueryRepository } from "./saved-query-repository.js";

/**
 * Optional end-to-end verification of the visual query path against real
 * PostgreSQL: metadata validation, shared SQL generation, bound parameters,
 * and execution through the normal SQL service. Enable with
 * ROWSCOPE_TEST_DATABASE_URL pointing at a disposable database.
 */
const databaseUrl = process.env.ROWSCOPE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("Visual Query Builder with real PostgreSQL", () => {
  const schema = `rowscope_builder_${Date.now()}`;
  const connectionId = "11111111-1111-4111-8111-111111111111";
  const database = "rowscope_demo";
  const customersId = "22222222-2222-4222-8222-222222222222";
  const ordersId = "33333333-3333-4333-8333-333333333333";
  const mixedId = "44444444-4444-4444-8444-444444444444";

  let pool: Pool;
  let service: QueryBuilderService;
  let history: { insert: ReturnType<typeof vi.fn> };

  const metadata = [
    {
      schema,
      relation: "customers",
      kind: "table" as const,
      columns: [
        { name: "id", dataType: "integer" },
        { name: "name", dataType: "text" },
      ],
    },
    {
      schema,
      relation: "orders",
      kind: "table" as const,
      columns: [
        { name: "id", dataType: "integer" },
        { name: "customer_id", dataType: "integer" },
        { name: "total", dataType: "numeric" },
      ],
    },
    {
      schema,
      relation: "Mixed Table",
      kind: "table" as const,
      columns: [
        { name: "Order", dataType: "integer" },
        { name: "select", dataType: "text" },
      ],
    },
  ];

  function column(sourceId: string, name: string): VisualColumnRef {
    return { sourceId, column: name };
  }

  function emptyWhere(): VisualFilterGroup {
    return { kind: "group", id: randomUUID(), combinator: "and", children: [] };
  }

  function baseDefinition(): VisualQueryDefinition {
    return {
      version: 1,
      sources: [
        {
          id: customersId,
          schema,
          relation: "customers",
          alias: "c",
          position: { x: 0, y: 0 },
        },
        {
          id: ordersId,
          schema,
          relation: "orders",
          alias: "o",
          position: { x: 300, y: 0 },
        },
      ],
      select: [
        {
          kind: "column",
          id: randomUUID(),
          column: column(ordersId, "id"),
          alias: "order_id",
        },
      ],
      joins: [],
      where: emptyWhere(),
      groupBy: [],
      having: [],
      orderBy: [],
      limit: null,
      offset: null,
    };
  }

  function withJoin(type: VisualJoinType): VisualQueryDefinition {
    const definition = baseDefinition();

    definition.joins = [
      {
        id: randomUUID(),
        type,
        leftSourceId: customersId,
        rightSourceId: ordersId,
        conditions:
          type === "cross"
            ? []
            : [
                {
                  id: randomUUID(),
                  left: column(customersId, "id"),
                  right: column(ordersId, "customer_id"),
                  operator: "eq",
                },
              ],
      },
    ];

    return definition;
  }

  async function rows(definition: VisualQueryDefinition): Promise<unknown[][]> {
    const response = await service.execute(connectionId, database, {
      executionId: randomUUID(),
      query: definition,
    });

    expect(response.execution.status).toBe("success");

    return (response.execution.results[0]?.rows ?? []) as unknown[][];
  }

  beforeAll(async () => {
    pool = new PgPool({ connectionString: databaseUrl });
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(
      `CREATE TABLE ${schema}.customers (id integer PRIMARY KEY, name text NOT NULL)`,
    );
    await pool.query(
      `CREATE TABLE ${schema}.orders (
        id integer PRIMARY KEY,
        customer_id integer REFERENCES ${schema}.customers (id),
        total numeric
      )`,
    );
    await pool.query(`CREATE TABLE ${schema}."Mixed Table" ("Order" integer, "select" text)`);

    history = { insert: vi.fn() };
    const explorer = {
      queryBuilderSources: async (
        _connectionId: string,
        _database: string,
        references: Array<{ schema: string; relation: string }>,
      ) =>
        references.map((reference) => {
          const match = metadata.find(
            (entry) => entry.schema === reference.schema && entry.relation === reference.relation,
          );

          return match ?? null;
        }),
      requireTargetPool: async () => pool,
    };
    const execution = new SqlExecutionService(
      explorer as unknown as ExplorerService,
      { nameFor: () => "Integration" } as unknown as ConnectionService,
      history as unknown as QueryHistoryRepository,
      { get: () => undefined } as unknown as ConfigService,
    );
    const saved = {
      list: () => [] as SavedVisualQuery[],
      find: () => null,
      insert: (query: SavedVisualQuery) => query,
      update: () => true,
      delete: () => true,
    };

    service = new QueryBuilderService(
      explorer as unknown as ExplorerService,
      execution,
      saved as unknown as SavedQueryRepository,
    );
  });

  afterAll(async () => {
    if (!pool) {
      return;
    }

    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  });

  beforeEach(async () => {
    history.insert.mockClear();
    await pool.query(`TRUNCATE ${schema}.orders, ${schema}.customers, ${schema}."Mixed Table"`);
    await pool.query(
      `INSERT INTO ${schema}.customers (id, name) VALUES (1, 'Acme'), (2, 'Beta'), (3, 'Gamma')`,
    );
    await pool.query(
      `INSERT INTO ${schema}.orders (id, customer_id, total) VALUES
        (1, 1, 10), (2, 1, 20), (3, 2, 5), (4, NULL, 7)`,
    );
    await pool.query(
      `INSERT INTO ${schema}."Mixed Table" ("Order", "select") VALUES
        (1, 'needle'), (2, 'haystack')`,
    );
  });

  it("runs every join type with the expected row counts", async () => {
    expect(await rows(withJoin("inner"))).toHaveLength(3);
    expect(await rows(withJoin("left"))).toHaveLength(4);
    expect(await rows(withJoin("right"))).toHaveLength(4);
    expect(await rows(withJoin("full"))).toHaveLength(5);
    expect(await rows(withJoin("cross"))).toHaveLength(12);
  });

  it("runs nested AND/OR filters with bound values", async () => {
    const definition = withJoin("left");

    definition.select = [
      { kind: "column", id: randomUUID(), column: column(customersId, "name"), alias: null },
    ];
    definition.where = {
      kind: "group",
      id: randomUUID(),
      combinator: "and",
      children: [
        {
          kind: "condition",
          id: randomUUID(),
          column: column(customersId, "name"),
          operator: "ilike",
          value: "%a%",
          values: [],
          upperValue: null,
        },
        {
          kind: "group",
          id: randomUUID(),
          combinator: "or",
          children: [
            {
              kind: "condition",
              id: randomUUID(),
              column: column(customersId, "id"),
              operator: "eq",
              value: 1,
              values: [],
              upperValue: null,
            },
            {
              kind: "condition",
              id: randomUUID(),
              column: column(customersId, "id"),
              operator: "eq",
              value: 2,
              values: [],
              upperValue: null,
            },
          ],
        },
      ],
    };
    definition.orderBy = [
      {
        id: randomUUID(),
        kind: "column",
        column: column(customersId, "name"),
        aggregate: null,
        direction: "asc",
        nulls: "default",
      },
    ];

    const result = await rows(definition);

    expect(result.map((row) => row[0])).toEqual(["Acme", "Acme", "Beta"]);
    expect(history.insert).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }));
  });

  it("keeps SQL injection text as data and never concatenates it", async () => {
    const definition = baseDefinition();
    const attack = `Acme'; DROP TABLE ${schema}.customers; --`;

    definition.sources = definition.sources.filter((source) => source.id === customersId);
    definition.select = [
      { kind: "column", id: randomUUID(), column: column(customersId, "id"), alias: null },
    ];
    definition.where = {
      kind: "group",
      id: randomUUID(),
      combinator: "and",
      children: [
        {
          kind: "condition",
          id: randomUUID(),
          column: column(customersId, "name"),
          operator: "eq",
          value: attack,
          values: [],
          upperValue: null,
        },
      ],
    };

    expect(await rows(definition)).toHaveLength(0);

    const check = await pool.query(`SELECT count(*)::int AS count FROM ${schema}.customers`);

    expect(check.rows[0]?.count).toBe(3);
    expect(history.insert.mock.calls.at(-1)?.[0]).toMatchObject({
      sql: expect.stringContaining("$1"),
    });
    expect(JSON.stringify(history.insert.mock.calls.at(-1)?.[0])).not.toContain(attack);
  });

  it("runs grouped aggregates, HAVING, and aggregate sorting", async () => {
    const definition = withJoin("left");

    definition.select = [
      { kind: "column", id: randomUUID(), column: column(customersId, "name"), alias: null },
      {
        kind: "aggregate",
        id: randomUUID(),
        aggregate: { function: "count", sourceId: ordersId, column: "id" },
        alias: "order_count",
      },
      {
        kind: "aggregate",
        id: randomUUID(),
        aggregate: { function: "sum", sourceId: ordersId, column: "total" },
        alias: "order_total",
      },
    ];
    definition.groupBy = [column(customersId, "name")];
    definition.having = [
      {
        id: randomUUID(),
        aggregate: { function: "count", sourceId: ordersId, column: "id" },
        operator: "gt",
        value: 1,
        values: [],
        upperValue: null,
      },
    ];
    definition.orderBy = [
      {
        id: randomUUID(),
        kind: "aggregate",
        column: null,
        aggregate: { function: "count", sourceId: ordersId, column: "id" },
        direction: "desc",
        nulls: "default",
      },
    ];

    const result = await rows(definition);

    expect(result).toHaveLength(1);
    expect(result[0]?.[0]).toBe("Acme");
    expect(result[0]?.[1]).toBe("2");
  });

  it("applies multi-column ordering, NULLS LAST, LIMIT, and OFFSET", async () => {
    const definition = baseDefinition();

    definition.sources = definition.sources.filter((source) => source.id === ordersId);
    definition.select = [
      { kind: "column", id: randomUUID(), column: column(ordersId, "id"), alias: null },
      { kind: "column", id: randomUUID(), column: column(ordersId, "total"), alias: null },
    ];
    definition.orderBy = [
      {
        id: randomUUID(),
        kind: "column",
        column: column(ordersId, "total"),
        aggregate: null,
        direction: "desc",
        nulls: "last",
      },
      {
        id: randomUUID(),
        kind: "column",
        column: column(ordersId, "id"),
        aggregate: null,
        direction: "asc",
        nulls: "last",
      },
    ];
    definition.limit = 2;
    definition.offset = 1;

    const result = await rows(definition);

    expect(result).toEqual([
      [1, "10"],
      [4, "7"],
    ]);
  });

  it("quotes special schema, table, and column identifiers", async () => {
    const definition: VisualQueryDefinition = {
      version: 1,
      sources: [
        {
          id: mixedId,
          schema,
          relation: "Mixed Table",
          alias: null,
          position: { x: 0, y: 0 },
        },
      ],
      select: [
        {
          kind: "column",
          id: randomUUID(),
          column: column(mixedId, "Order"),
          alias: null,
        },
        {
          kind: "column",
          id: randomUUID(),
          column: column(mixedId, "select"),
          alias: "reserved",
        },
      ],
      joins: [],
      where: {
        kind: "group",
        id: randomUUID(),
        combinator: "and",
        children: [
          {
            kind: "condition",
            id: randomUUID(),
            column: column(mixedId, "select"),
            operator: "eq",
            value: "needle",
            values: [],
            upperValue: null,
          },
        ],
      },
      groupBy: [],
      having: [],
      orderBy: [],
      limit: null,
      offset: null,
    };
    const response = await service.execute(connectionId, database, {
      executionId: randomUUID(),
      query: definition,
    });

    expect(response.sql).toContain(`"Mixed Table"`);
    expect(response.sql).toContain(`"Order"`);
    expect(response.sql).toContain(`"select"`);
    expect(response.execution.results[0]?.rows).toEqual([[1, "needle"]]);
  });

  it("rejects metadata references that do not exist in PostgreSQL", async () => {
    const definition = baseDefinition();

    definition.select = [
      {
        kind: "column",
        id: randomUUID(),
        column: column(customersId, "missing"),
        alias: null,
      } satisfies VisualSelectItem,
    ];

    await expect(service.preview(connectionId, database, definition)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(history.insert).not.toHaveBeenCalled();
  });
});
