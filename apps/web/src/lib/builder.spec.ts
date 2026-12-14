import type {
  ForeignKeyInfo,
  RelationColumn,
  RelationStructure,
  VisualJoin,
  VisualQueryDefinition,
  VisualSource,
} from "@rowscope/shared-types";
import { describe, expect, it } from "vitest";

import {
  addAggregate,
  addColumnSort,
  addFilterCondition,
  addFilterGroup,
  addHaving,
  addJoin,
  addSource,
  aggregateKey,
  autoLayout,
  cloneDefinition,
  countConditions,
  createDefinition,
  definitionHasContent,
  definitionSignature,
  filterDepth,
  joinFromSuggestion,
  joinedSourceIds,
  moveSort,
  moveSource,
  paginationLabel,
  removeFilterNode,
  removeJoin,
  removeSelectItem,
  removeSource,
  savedSignature,
  selectAllColumns,
  setSourceAlias,
  suggestedJoins,
  toggleColumn,
  toggleGroupBy,
  unjoinedSources,
  updateFilterCondition,
  updateHaving,
  updateJoinType,
  updateSort,
} from "./builder";

const customersId = "11111111-1111-4111-8111-111111111111";
const ordersId = "22222222-2222-4222-8222-222222222222";

function column(name: string, dataType = "text", primaryKey = false): RelationColumn {
  return {
    name,
    ordinalPosition: 1,
    dataType,
    underlyingType: dataType,
    typeName: dataType,
    typeSchema: "pg_catalog",
    typeKind: "base",
    isArray: false,
    nullable: !primaryKey,
    defaultValue: null,
    isIdentity: false,
    identityGeneration: null,
    isGenerated: false,
    generatedKind: null,
    isPrimaryKey: primaryKey,
  };
}

function foreignKey(name: string, sourceColumns: string[]): ForeignKeyInfo {
  return {
    name,
    sourceSchema: "public",
    sourceRelation: "orders",
    sourceColumns,
    referencedSchema: "public",
    referencedRelation: "customers",
    referencedColumns: sourceColumns.map(() => "id"),
    onUpdate: "no_action",
    onDelete: "no_action",
    matchType: "simple",
    deferrable: false,
    initiallyDeferred: false,
    definition: `FOREIGN KEY (${sourceColumns.join(", ")}) REFERENCES public.customers (id)`,
  };
}

function structure(
  name: string,
  columns: RelationColumn[],
  foreignKeys: ForeignKeyInfo[] = [],
): RelationStructure {
  return {
    schema: "public",
    name,
    kind: "table",
    owner: "postgres",
    estimatedRows: 10,
    totalSizeBytes: 8192,
    comment: null,
    viewDefinition: null,
    columns,
    primaryKey: { name: `${name}_pkey`, columns: ["id"] },
    foreignKeys,
    indexes: [],
    constraints: [],
  };
}

const customersStructure = structure("customers", [
  column("id", "integer", true),
  column("name"),
  column("active", "boolean"),
]);
const ordersStructure = structure(
  "orders",
  [column("id", "integer", true), column("customer_id", "integer"), column("total", "numeric")],
  [foreignKey("fk_orders_customer", ["customer_id"])],
);

function source(id: string, relation: string): VisualSource {
  return { id, schema: "public", relation, alias: null, position: { x: 0, y: 0 } };
}

function baseDefinition(): VisualQueryDefinition {
  let definition = createDefinition();

  definition = addSource(definition, source(customersId, "customers"), customersStructure.columns);

  return definition;
}

function withBothTables(): VisualQueryDefinition {
  let definition = baseDefinition();

  definition = addSource(definition, source(ordersId, "orders"), ordersStructure.columns);

  return definition;
}

function manualJoin(): VisualJoin {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    type: "inner",
    leftSourceId: customersId,
    rightSourceId: ordersId,
    conditions: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        left: { sourceId: customersId, column: "id" },
        right: { sourceId: ordersId, column: "customer_id" },
        operator: "eq",
      },
    ],
  };
}

describe("builder state", () => {
  it("adds a table with every column selected and rejects duplicates", () => {
    const definition = baseDefinition();

    expect(definition.sources).toHaveLength(1);
    expect(definition.select).toHaveLength(3);
    expect(
      addSource(definition, source(customersId, "customers"), customersStructure.columns),
    ).toBe(definition);
  });

  it("toggles columns and supports select all and clear", () => {
    let definition = baseDefinition();

    definition = toggleColumn(definition, { sourceId: customersId, column: "name" });
    expect(definition.select).toHaveLength(2);
    definition = toggleColumn(definition, { sourceId: customersId, column: "name" });
    expect(definition.select).toHaveLength(3);
    definition = selectAllColumns(definition, customersId, customersStructure.columns);
    expect(definition.select).toHaveLength(3);

    const item = definition.select[0];

    expect(item).toBeDefined();
    definition = removeSelectItem(definition, item!.id);
    expect(definition.select).toHaveLength(2);
  });

  it("moves tables, sets aliases, and auto-layouts by join depth", () => {
    let definition = withBothTables();

    definition = addJoin(definition, manualJoin());
    definition = moveSource(definition, customersId, { x: 12.4, y: 9.6 });
    definition = setSourceAlias(definition, ordersId, "  o  ");

    expect(definition.sources[0]?.position).toEqual({ x: 12, y: 10 });
    expect(definition.sources[1]?.alias).toBe("o");

    const laidOut = autoLayout(definition);

    expect(laidOut.sources[0]?.position).not.toEqual(laidOut.sources[1]?.position);
    expect(laidOut.sources[0]?.position.x).toBeLessThan(laidOut.sources[1]?.position.x ?? 0);
  });

  it("removes every reference to a removed table", () => {
    let definition = withBothTables();

    definition = addJoin(definition, manualJoin());
    definition = addFilterCondition(definition, definition.where.id, {
      sourceId: customersId,
      column: "active",
    });
    definition = addFilterCondition(definition, definition.where.id, {
      sourceId: ordersId,
      column: "total",
    });
    definition = addHaving(definition, { function: "count", sourceId: ordersId, column: "id" });
    definition = toggleGroupBy(definition, { sourceId: ordersId, column: "total" });
    definition = addColumnSort(definition, { sourceId: ordersId, column: "total" });

    const removed = removeSource(definition, ordersId);

    expect(removed.sources).toHaveLength(1);
    expect(removed.joins).toEqual([]);
    expect(
      removed.select.every(
        (item) => item.kind === "column" && item.column.sourceId === customersId,
      ),
    ).toBe(true);
    expect(countConditions(removed.where)).toBe(1);
    expect(removed.having).toEqual([]);
    expect(removed.groupBy).toEqual([]);
    expect(removed.orderBy).toEqual([]);
  });

  it("discovers foreign-key joins in both directions", () => {
    const forward = withBothTables();
    const forwardSuggestions = suggestedJoins(forward, {
      [customersId]: customersStructure,
      [ordersId]: ordersStructure,
    });

    expect(forwardSuggestions).toHaveLength(1);
    expect(forwardSuggestions[0]).toMatchObject({
      leftSourceId: customersId,
      rightSourceId: ordersId,
      foreignKeyName: "fk_orders_customer",
      conditions: [{ leftColumn: "id", rightColumn: "customer_id" }],
    });

    let reverse = createDefinition();

    reverse = addSource(reverse, source(ordersId, "orders"), ordersStructure.columns);
    reverse = addSource(reverse, source(customersId, "customers"), customersStructure.columns);
    const reverseSuggestions = suggestedJoins(reverse, {
      [customersId]: customersStructure,
      [ordersId]: ordersStructure,
    });

    expect(reverseSuggestions[0]).toMatchObject({
      leftSourceId: ordersId,
      rightSourceId: customersId,
      conditions: [{ leftColumn: "customer_id", rightColumn: "id" }],
    });

    const joined = joinFromSuggestion(forward, forwardSuggestions[0]!);

    expect(joined.joins).toHaveLength(1);
    expect(joinedSourceIds(joined).size).toBe(2);
    expect(unjoinedSources(joined)).toEqual([]);
  });

  it("does not suggest a join for a table with no foreign key", () => {
    let definition = withBothTables();

    definition = {
      ...definition,
      sources: definition.sources.map((entry) =>
        entry.id === customersId ? { ...entry, relation: "unrelated" } : entry,
      ),
    };

    expect(
      suggestedJoins(definition, {
        [ordersId]: ordersStructure,
      }),
    ).toEqual([]);
  });

  it("updates join type and clears CROSS conditions", () => {
    const joined = addJoin(withBothTables(), manualJoin());
    const cross = updateJoinType(joined, manualJoin().id, "cross");

    expect(cross.joins[0]?.conditions).toEqual([]);
    expect(removeJoin(cross, manualJoin().id).joins).toEqual([]);
  });

  it("builds and edits nested filter groups", () => {
    let definition = baseDefinition();
    const rootId = definition.where.id;

    definition = addFilterCondition(definition, rootId, {
      sourceId: customersId,
      column: "name",
    });
    definition = addFilterGroup(definition, rootId);

    const nested = definition.where.children[1];

    expect(nested?.kind).toBe("group");
    definition = addFilterCondition(definition, nested!.id, {
      sourceId: customersId,
      column: "active",
    });

    const condition = definition.where.children[0];

    expect(condition?.kind).toBe("condition");
    definition = updateFilterCondition(definition, condition!.id, {
      operator: "ilike",
      value: "%acme%",
    });

    expect(countConditions(definition.where)).toBe(2);
    expect(filterDepth(definition.where)).toBe(3);

    const updated = definition.where.children[0];

    expect(updated).toMatchObject({ operator: "ilike", value: "%acme%" });

    definition = removeFilterNode(definition, nested!.id);
    expect(countConditions(definition.where)).toBe(1);
  });

  it("adds, edits, reorders, and removes sorts", () => {
    let definition = withBothTables();

    definition = addColumnSort(definition, { sourceId: customersId, column: "id" });
    definition = addColumnSort(definition, { sourceId: customersId, column: "id" });
    definition = addAggregate(definition, { function: "count", sourceId: null, column: null });

    const aggregateItem = definition.select.find((item) => item.kind === "aggregate");

    expect(aggregateItem?.kind).toBe("aggregate");
    definition = addColumnSort(definition, { sourceId: ordersId, column: "total" });

    expect(definition.orderBy).toHaveLength(2);

    const first = definition.orderBy[0];
    const second = definition.orderBy[1];

    definition = updateSort(definition, second!.id, { direction: "desc", nulls: "last" });
    expect(definition.orderBy[1]).toMatchObject({ direction: "desc", nulls: "last" });

    definition = moveSort(definition, second!.id, -1);
    expect(definition.orderBy[0]?.direction).toBe("desc");
    expect(definition.orderBy[1]?.id).toBe(first!.id);
  });

  it("tracks grouping, HAVING, and pagination", () => {
    let definition = baseDefinition();

    definition = toggleGroupBy(definition, { sourceId: customersId, column: "name" });
    expect(definition.groupBy).toHaveLength(1);
    definition = toggleGroupBy(definition, { sourceId: customersId, column: "name" });
    expect(definition.groupBy).toHaveLength(0);

    definition = addHaving(definition, { function: "count", sourceId: null, column: null });
    expect(definition.having[0]?.operator).toBe("gt");
    definition = updateHaving(definition, definition.having[0]!.id, {
      value: 5,
      operator: "gte",
    });
    expect(definition.having[0]).toMatchObject({ value: 5, operator: "gte" });

    definition = { ...definition, limit: 50, offset: 10 };
    expect(paginationLabel(definition)).toBe("LIMIT 50 · OFFSET 10");
    expect(definitionHasContent(definition)).toBe(true);
  });

  it("clones definitions and detects saved changes", () => {
    const definition = withBothTables();
    const copy = cloneDefinition(definition);

    copy.sources[0]!.position = { x: 500, y: 500 };
    expect(definition.sources[0]?.position).toEqual({ x: 0, y: 0 });

    const signature = definitionSignature("Report", definition);

    expect(signature).toBe(definitionSignature("Report", cloneDefinition(definition)));
    expect(signature).not.toBe(definitionSignature("Renamed", definition));
    expect(
      savedSignature({
        id: "55555555-5555-4555-8555-555555555555",
        connectionId: "66666666-6666-4666-8666-666666666666",
        database: "app",
        name: "Report",
        definition,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe(signature);
  });

  it("keeps aggregate keys stable", () => {
    expect(aggregateKey({ function: "count", sourceId: null, column: null })).toBe(
      aggregateKey({ function: "count", sourceId: null, column: null }),
    );
    expect(aggregateKey({ function: "sum", sourceId: customersId, column: "x" })).not.toBe(
      aggregateKey({ function: "avg", sourceId: customersId, column: "x" }),
    );
  });
});
