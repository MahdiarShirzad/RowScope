import type {
  VisualAggregate,
  VisualColumnRef,
  VisualFilterCondition,
  VisualFilterGroup,
  VisualJoin,
  VisualQueryDefinition,
  VisualSelectItem,
  VisualSource,
} from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import { generateVisualSql, quoteIdentifier, VisualSqlError } from "./generate.js";

function uuid(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
}

function source(
  id: number,
  relation: string,
  alias: string | null = null,
  schema = "public",
): VisualSource {
  return { id: uuid(id), schema, relation, alias, position: { x: 0, y: 0 } };
}

const customers = source(1, "customers", "c");
const orders = source(2, "orders", "o");

function column(sourceId: number, name: string): VisualColumnRef {
  return { sourceId: uuid(sourceId), column: name };
}

function columnItem(id: number, sourceId: number, name: string, alias: string | null = null) {
  return {
    kind: "column" as const,
    id: uuid(id),
    column: column(sourceId, name),
    alias,
  };
}

function aggregate(
  fn: VisualAggregate["function"],
  sourceId: number | null,
  name: string | null,
): VisualAggregate {
  return {
    function: fn,
    sourceId: sourceId === null ? null : uuid(sourceId),
    column: name,
  };
}

function aggregateItem(
  id: number,
  fn: VisualAggregate["function"],
  sourceId: number | null,
  name: string | null,
  alias: string | null = null,
) {
  return {
    kind: "aggregate" as const,
    id: uuid(id),
    aggregate: aggregate(fn, sourceId, name),
    alias,
  };
}

function group(
  children: VisualFilterGroup["children"],
  combinator: VisualFilterGroup["combinator"] = "and",
) {
  return { kind: "group" as const, id: uuid(900), combinator, children };
}

function condition(
  id: number,
  sourceId: number,
  name: string,
  operator: VisualFilterCondition["operator"],
  value: VisualFilterCondition["value"] = null,
  extra: Partial<VisualFilterCondition> = {},
): VisualFilterCondition {
  return {
    kind: "condition",
    id: uuid(id),
    column: column(sourceId, name),
    operator,
    value,
    values: [],
    upperValue: null,
    ...extra,
  };
}

function join(
  id: number,
  type: VisualJoin["type"],
  leftSourceId: number,
  rightSourceId: number,
  conditions: VisualJoin["conditions"] = [
    {
      id: uuid(id + 100),
      left: column(leftSourceId, "id"),
      right: column(rightSourceId, "customer_id"),
      operator: "eq",
    },
  ],
): VisualJoin {
  return {
    id: uuid(id),
    type,
    leftSourceId: uuid(leftSourceId),
    rightSourceId: uuid(rightSourceId),
    conditions,
  };
}

function definition(partial: Partial<VisualQueryDefinition>): VisualQueryDefinition {
  return {
    version: 1,
    sources: [customers],
    select: [columnItem(10, 1, "id")],
    joins: [],
    where: group([]),
    groupBy: [],
    having: [],
    orderBy: [],
    limit: null,
    offset: null,
    ...partial,
  };
}

describe("quoteIdentifier", () => {
  it("quotes every identifier and doubles embedded quotes", () => {
    expect(quoteIdentifier("users")).toBe('"users"');
    expect(quoteIdentifier("order items")).toBe('"order items"');
    expect(quoteIdentifier('weird"name')).toBe('"weird""name"');
    expect(quoteIdentifier("MixedCase")).toBe('"MixedCase"');
  });

  it("rejects empty names and NUL characters", () => {
    expect(() => quoteIdentifier("")).toThrow(VisualSqlError);
    expect(() => quoteIdentifier("bad\0name")).toThrow(VisualSqlError);
  });
});

describe("generateVisualSql", () => {
  it("generates a deterministic single-table query with aliases", () => {
    const query = definition({
      select: [columnItem(10, 1, "id", "customer id"), columnItem(11, 1, "name")],
    });
    const generated = generateVisualSql(query);

    expect(generated).toEqual({
      sql: [
        "SELECT",
        '  "c"."id" AS "customer id",',
        '  "c"."name"',
        'FROM "public"."customers" AS "c"',
      ].join("\n"),
      parameters: [],
    });
    expect(generateVisualSql(query)).toEqual(generated);
  });

  it("quotes special and schema-qualified identifiers", () => {
    const odd = source(3, "order items", 'o"i', 'sales"data');
    const generated = generateVisualSql(
      definition({
        sources: [odd],
        select: [columnItem(10, 3, 'total"amount')],
      }),
    );

    expect(generated.sql).toContain('FROM "sales""data"."order items" AS "o""i"');
    expect(generated.sql).toContain('"o""i"."total""amount"');
  });

  it("joins multiple tables and keeps duplicate column names unambiguous", () => {
    const generated = generateVisualSql(
      definition({
        sources: [customers, orders],
        select: [columnItem(10, 1, "id"), columnItem(11, 2, "id")],
        joins: [join(20, "inner", 1, 2)],
      }),
    );

    expect(generated.sql).toBe(
      [
        "SELECT",
        '  "c"."id",',
        '  "o"."id"',
        'FROM "public"."customers" AS "c"',
        'INNER JOIN "public"."orders" AS "o" ON "c"."id" = "o"."customer_id"',
      ].join("\n"),
    );
  });

  it("supports every join type", () => {
    const expectations = {
      inner: "INNER JOIN",
      left: "LEFT JOIN",
      right: "RIGHT JOIN",
      full: "FULL OUTER JOIN",
    } as const;

    for (const [type, keyword] of Object.entries(expectations)) {
      const generated = generateVisualSql(
        definition({
          sources: [customers, orders],
          select: [columnItem(10, 1, "id")],
          joins: [join(20, type as VisualJoin["type"], 1, 2)],
        }),
      );

      expect(generated.sql).toContain(`${keyword} "public"."orders"`);
    }

    const cross = generateVisualSql(
      definition({
        sources: [customers, orders],
        select: [columnItem(10, 1, "id")],
        joins: [join(20, "cross", 1, 2, [])],
      }),
    );

    expect(cross.sql).toContain('CROSS JOIN "public"."orders" AS "o"');
    expect(cross.sql).not.toContain(" ON ");
  });

  it("renders nested AND and OR groups with ordered parameters", () => {
    const generated = generateVisualSql(
      definition({
        where: group([
          condition(30, 1, "active", "eq", true),
          group(
            [condition(31, 1, "name", "ilike", "%acme%"), condition(32, 1, "id", "gt", 5)],
            "or",
          ),
        ]),
      }),
    );

    expect(generated.sql).toContain(
      'WHERE "c"."active" = $1 AND ("c"."name" ILIKE $2 OR "c"."id" > $3)',
    );
    expect(generated.parameters).toEqual([true, "%acme%", 5]);
  });

  it("renders NULL, IN, NOT IN, BETWEEN, and text operators", () => {
    const generated = generateVisualSql(
      definition({
        where: group(
          [
            condition(30, 1, "deleted_at", "is_null"),
            condition(31, 1, "status", "in", null, { values: ["new", "paid"] }),
            condition(32, 1, "status", "not_in", null, { values: ["void"] }),
            condition(33, 1, "total", "between", 10, { upperValue: 20 }),
            condition(34, 1, "name", "like", "A%"),
            condition(35, 1, "name", "neq", "nobody"),
          ],
          "or",
        ),
      }),
    );

    expect(generated.sql).toContain(
      'WHERE "c"."deleted_at" IS NULL OR "c"."status" IN ($1, $2) ' +
        'OR "c"."status" NOT IN ($3) OR "c"."total" BETWEEN $4 AND $5 ' +
        'OR "c"."name" LIKE $6 OR "c"."name" <> $7',
    );
    expect(generated.parameters).toEqual(["new", "paid", "void", 10, 20, "A%", "nobody"]);
  });

  it("generates aggregates, GROUP BY, and HAVING parameters", () => {
    const generated = generateVisualSql(
      definition({
        sources: [customers, orders],
        select: [
          columnItem(10, 1, "id"),
          aggregateItem(11, "count", null, null, "order count"),
          aggregateItem(12, "sum", 2, "amount", "total"),
        ],
        joins: [join(20, "left", 1, 2)],
        groupBy: [column(1, "id")],
        having: [
          {
            id: uuid(40),
            aggregate: aggregate("count", null, null),
            operator: "gt",
            value: 1,
            values: [],
            upperValue: null,
          },
          {
            id: uuid(41),
            aggregate: aggregate("sum", 2, "amount"),
            operator: "gte",
            value: 100,
            values: [],
            upperValue: null,
          },
        ],
      }),
    );

    expect(generated.sql).toContain('COUNT(*) AS "order count"');
    expect(generated.sql).toContain('SUM("o"."amount") AS "total"');
    expect(generated.sql).toContain('GROUP BY "c"."id"');
    expect(generated.sql).toContain('HAVING COUNT(*) > $1 AND SUM("o"."amount") >= $2');
    expect(generated.parameters).toEqual([1, 100]);
  });

  it("supports aggregate sorts, NULLS order, LIMIT, and OFFSET", () => {
    const generated = generateVisualSql(
      definition({
        sources: [customers, orders],
        select: [columnItem(10, 1, "id"), aggregateItem(11, "count", null, null)],
        joins: [join(20, "inner", 1, 2)],
        where: group([condition(30, 1, "active", "eq", true)]),
        groupBy: [column(1, "id")],
        orderBy: [
          {
            id: uuid(50),
            kind: "column",
            column: column(1, "id"),
            aggregate: null,
            direction: "desc",
            nulls: "last",
          },
          {
            id: uuid(51),
            kind: "aggregate",
            column: null,
            aggregate: aggregate("count", null, null),
            direction: "asc",
            nulls: "default",
          },
        ],
        limit: 25,
        offset: 50,
      }),
    );

    expect(generated.sql).toContain('ORDER BY "c"."id" DESC NULLS LAST, COUNT(*) ASC');
    expect(generated.sql).toContain("LIMIT 25");
    expect(generated.sql).toContain("OFFSET 50");
    expect(generated.parameters).toEqual([true]);
  });

  it("never places parameter values or injected identifiers in SQL text", () => {
    const odd = source(3, 'users"; DROP TABLE x; --', "u");
    const generated = generateVisualSql(
      definition({
        sources: [odd],
        select: [columnItem(10, 3, "id")],
        where: group([condition(30, 3, "name", "eq", "' OR 1=1 --")]),
      }),
    );

    expect(generated.sql).toContain('FROM "public"."users""; DROP TABLE x; --" AS "u"');
    expect(generated.sql).not.toContain("OR 1=1");
    expect(generated.sql).toContain('"u"."name" = $1');
    expect(generated.parameters).toEqual(["' OR 1=1 --"]);
  });

  it("rejects malformed references and broken joins", () => {
    expect(() => generateVisualSql(definition({ sources: [], select: [] }))).toThrow(
      /at least one table/,
    );
    expect(() => generateVisualSql(definition({ select: [] }))).toThrow(/Select at least one/);
    expect(() => generateVisualSql(definition({ select: [columnItem(10, 2, "id")] }))).toThrow(
      /not on the canvas/,
    );
    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, orders],
          joins: [],
          select: [columnItem(10, 1, "id")],
        }),
      ),
    ).toThrow(/not joined/);
    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, orders],
          joins: [join(20, "inner", 2, 1)],
        }),
      ),
    ).toThrow(/joined twice/);
    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, orders],
          joins: [join(20, "inner", 1, 2, [])],
        }),
      ),
    ).toThrow(/needs a condition/);
    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, orders],
          joins: [
            join(20, "cross", 1, 2, [
              {
                id: uuid(120),
                left: column(1, "id"),
                right: column(2, "customer_id"),
                operator: "eq",
              },
            ]),
          ],
        }),
      ),
    ).toThrow(/CROSS JOIN/);
  });

  it("rejects duplicate aliases and duplicate tables", () => {
    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, { ...orders, alias: "c" }],
          joins: [join(20, "inner", 1, 2)],
        }),
      ),
    ).toThrow(/alias "c" is used twice/);

    expect(() =>
      generateVisualSql(
        definition({
          sources: [customers, { ...customers, id: uuid(3), alias: "c2" }],
          joins: [join(20, "inner", 1, 2)],
        }),
      ),
    ).toThrow(/added twice/);

    expect(() =>
      generateVisualSql(
        definition({
          select: [columnItem(10, 1, "id", "value"), columnItem(11, 1, "name", "value")],
        }),
      ),
    ).toThrow(/output alias "value" is used twice/);
  });

  it("rejects incomplete filter values", () => {
    expect(() =>
      generateVisualSql(
        definition({ where: group([condition(30, 1, "name", "in", null, { values: [] })]) }),
      ),
    ).toThrow(/at least one value/);
    expect(() =>
      generateVisualSql(definition({ where: group([condition(30, 1, "total", "between", 10)]) })),
    ).toThrow(/needs a value/);
    expect(() =>
      generateVisualSql(definition({ where: group([condition(30, 1, "total", "eq")]) })),
    ).toThrow(/needs a value/);
  });

  it("rejects invalid pagination values", () => {
    expect(() => generateVisualSql(definition({ limit: 0 }))).toThrow(/LIMIT/);
    expect(() => generateVisualSql(definition({ offset: -1 }))).toThrow(/OFFSET/);
  });

  it("keeps aggregate select item types explicit", () => {
    const items: VisualSelectItem[] = [aggregateItem(10, "max", 1, "id", "largest")];
    const generated = generateVisualSql(definition({ select: items }));

    expect(generated.sql).toContain('MAX("c"."id") AS "largest"');
  });
});
