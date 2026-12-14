import type {
  RelationStructure,
  SavedVisualQuery,
  VisualAggregate,
  VisualColumnRef,
  VisualFilterCondition,
  VisualFilterGroup,
  VisualFilterNode,
  VisualFilterOperator,
  VisualHavingCondition,
  VisualJoin,
  VisualJoinCondition,
  VisualJoinType,
  VisualQueryDefinition,
  VisualScalar,
  VisualSelectItem,
  VisualSortItem,
  VisualSource,
} from "@rowscope/shared-types";

export const UNTITLED_QUERY_NAME = "Untitled query";

export const JOIN_TYPE_LABELS: Record<VisualJoinType, string> = {
  inner: "INNER JOIN",
  left: "LEFT JOIN",
  right: "RIGHT JOIN",
  full: "FULL OUTER JOIN",
  cross: "CROSS JOIN",
};

export const AGGREGATE_LABELS: Record<VisualAggregate["function"], string> = {
  count: "COUNT",
  sum: "SUM",
  avg: "AVG",
  min: "MIN",
  max: "MAX",
};

export const FILTER_OPERATOR_LABELS: Record<VisualFilterOperator, string> = {
  eq: "equals",
  neq: "not equals",
  lt: "less than",
  lte: "less than or equal",
  gt: "greater than",
  gte: "greater than or equal",
  like: "LIKE",
  ilike: "ILIKE",
  in: "IN",
  not_in: "NOT IN",
  is_null: "IS NULL",
  is_not_null: "IS NOT NULL",
  between: "BETWEEN",
};

export const FILTER_OPERATORS_WITHOUT_VALUE: VisualFilterOperator[] = ["is_null", "is_not_null"];
export const FILTER_OPERATORS_WITH_LIST: VisualFilterOperator[] = ["in", "not_in"];

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replaceAll(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function createFilterGroup(combinator: "and" | "or" = "and"): VisualFilterGroup {
  return { kind: "group", id: newId(), combinator, children: [] };
}

export function createDefinition(): VisualQueryDefinition {
  return {
    version: 1,
    sources: [],
    select: [],
    joins: [],
    where: createFilterGroup(),
    groupBy: [],
    having: [],
    orderBy: [],
    limit: null,
    offset: null,
  };
}

export function cloneDefinition(definition: VisualQueryDefinition): VisualQueryDefinition {
  return JSON.parse(JSON.stringify(definition)) as VisualQueryDefinition;
}

export function nextSourcePosition(definition: VisualQueryDefinition): { x: number; y: number } {
  const count = definition.sources.length;

  return { x: 40 + (count % 3) * 340, y: 40 + Math.floor(count / 3) * 280 };
}

export function addSource(
  definition: VisualQueryDefinition,
  source: VisualSource,
  columns: Array<{ name: string }>,
): VisualQueryDefinition {
  if (
    definition.sources.some(
      (entry) => entry.schema === source.schema && entry.relation === source.relation,
    )
  ) {
    return definition;
  }

  return {
    ...definition,
    sources: [...definition.sources, source],
    select: [
      ...definition.select,
      ...columns.map((column) => ({
        kind: "column" as const,
        id: newId(),
        column: { sourceId: source.id, column: column.name },
        alias: null,
      })),
    ],
  };
}

function pruneFilterNode(node: VisualFilterNode, sourceId: string): VisualFilterNode | null {
  if (node.kind === "condition") {
    return node.column.sourceId === sourceId ? null : node;
  }

  const children = node.children
    .map((child) => pruneFilterNode(child, sourceId))
    .filter((child): child is VisualFilterNode => child !== null);

  return { ...node, children };
}

function aggregateUsesSource(aggregate: VisualAggregate, sourceId: string): boolean {
  return aggregate.sourceId === sourceId;
}

export function removeSource(
  definition: VisualQueryDefinition,
  sourceId: string,
): VisualQueryDefinition {
  const pruned = pruneFilterNode(definition.where, sourceId);

  return {
    ...definition,
    sources: definition.sources.filter((source) => source.id !== sourceId),
    select: definition.select.filter((item) =>
      item.kind === "column"
        ? item.column.sourceId !== sourceId
        : !aggregateUsesSource(item.aggregate, sourceId),
    ),
    joins: definition.joins.filter(
      (join) => join.leftSourceId !== sourceId && join.rightSourceId !== sourceId,
    ),
    where:
      pruned && pruned.kind === "group" ? pruned : createFilterGroup(definition.where.combinator),
    groupBy: definition.groupBy.filter((reference) => reference.sourceId !== sourceId),
    having: definition.having.filter(
      (condition) => !aggregateUsesSource(condition.aggregate, sourceId),
    ),
    orderBy: definition.orderBy.filter((sort) =>
      sort.kind === "column"
        ? sort.column?.sourceId !== sourceId
        : sort.aggregate
          ? !aggregateUsesSource(sort.aggregate, sourceId)
          : true,
    ),
  };
}

export function moveSource(
  definition: VisualQueryDefinition,
  sourceId: string,
  position: { x: number; y: number },
): VisualQueryDefinition {
  return {
    ...definition,
    sources: definition.sources.map((source) =>
      source.id === sourceId
        ? { ...source, position: { x: Math.round(position.x), y: Math.round(position.y) } }
        : source,
    ),
  };
}

export function setSourceAlias(
  definition: VisualQueryDefinition,
  sourceId: string,
  alias: string,
): VisualQueryDefinition {
  const value = alias.trim().slice(0, 63);

  return {
    ...definition,
    sources: definition.sources.map((source) =>
      source.id === sourceId ? { ...source, alias: value.length > 0 ? value : null } : source,
    ),
  };
}

export function isColumnSelected(
  definition: VisualQueryDefinition,
  reference: VisualColumnRef,
): boolean {
  return definition.select.some(
    (item) =>
      item.kind === "column" &&
      item.column.sourceId === reference.sourceId &&
      item.column.column === reference.column,
  );
}

export function toggleColumn(
  definition: VisualQueryDefinition,
  reference: VisualColumnRef,
): VisualQueryDefinition {
  const selected = definition.select.filter(
    (item) =>
      item.kind === "column" &&
      item.column.sourceId === reference.sourceId &&
      item.column.column === reference.column,
  );

  if (selected.length > 0) {
    const removeIds = new Set(selected.map((item) => item.id));

    return { ...definition, select: definition.select.filter((item) => !removeIds.has(item.id)) };
  }

  return {
    ...definition,
    select: [...definition.select, { kind: "column", id: newId(), column: reference, alias: null }],
  };
}

export function selectAllColumns(
  definition: VisualQueryDefinition,
  sourceId: string,
  columns: Array<{ name: string }>,
): VisualQueryDefinition {
  const existing = new Set(
    definition.select
      .filter(
        (item): item is Extract<VisualSelectItem, { kind: "column" }> => item.kind === "column",
      )
      .filter((item) => item.column.sourceId === sourceId)
      .map((item) => item.column.column),
  );
  const additions = columns
    .filter((column) => !existing.has(column.name))
    .map((column) => ({
      kind: "column" as const,
      id: newId(),
      column: { sourceId, column: column.name },
      alias: null,
    }));

  return additions.length === 0
    ? definition
    : { ...definition, select: [...definition.select, ...additions] };
}

export function clearColumns(
  definition: VisualQueryDefinition,
  sourceId: string,
): VisualQueryDefinition {
  return {
    ...definition,
    select: definition.select.filter(
      (item) => item.kind !== "column" || item.column.sourceId !== sourceId,
    ),
    groupBy: definition.groupBy.filter((reference) => reference.sourceId !== sourceId),
  };
}

export function setSelectAlias(
  definition: VisualQueryDefinition,
  itemId: string,
  alias: string,
): VisualQueryDefinition {
  const value = alias.trim().slice(0, 63);

  return {
    ...definition,
    select: definition.select.map((item) =>
      item.id === itemId ? { ...item, alias: value.length > 0 ? value : null } : item,
    ),
  };
}

export function removeSelectItem(
  definition: VisualQueryDefinition,
  itemId: string,
): VisualQueryDefinition {
  const item = definition.select.find((entry) => entry.id === itemId);

  return {
    ...definition,
    select: definition.select.filter((entry) => entry.id !== itemId),
    groupBy:
      item?.kind === "column"
        ? definition.groupBy.filter(
            (reference) =>
              reference.sourceId !== item.column.sourceId ||
              reference.column !== item.column.column,
          )
        : definition.groupBy,
    orderBy:
      item?.kind === "column"
        ? definition.orderBy.filter(
            (sort) =>
              sort.kind !== "column" ||
              sort.column?.sourceId !== item.column.sourceId ||
              sort.column.column !== item.column.column,
          )
        : definition.orderBy,
  };
}

export function addAggregate(
  definition: VisualQueryDefinition,
  aggregate: VisualAggregate,
): VisualQueryDefinition {
  return {
    ...definition,
    select: [...definition.select, { kind: "aggregate", id: newId(), aggregate, alias: null }],
  };
}

export function sourceLabel(definition: VisualQueryDefinition, sourceId: string): string {
  const source = definition.sources.find((entry) => entry.id === sourceId);

  if (!source) {
    return "Unknown table";
  }

  return source.alias ? `${source.relation} (${source.alias})` : source.relation;
}

export function aggregateText(aggregate: VisualAggregate): string {
  return aggregate.column === null
    ? "COUNT(*)"
    : `${AGGREGATE_LABELS[aggregate.function]}(${aggregate.column})`;
}

export const savedQueryKeys = {
  all: (connectionId: string) => ["saved-visual-queries", connectionId] as const,
  list: (connectionId: string, database: string) =>
    [...savedQueryKeys.all(connectionId), database] as const,
};

export function columnKey(reference: VisualColumnRef): string {
  return `${reference.sourceId}\u0000${reference.column}`;
}

export function aggregateKey(aggregate: VisualAggregate): string {
  return `${aggregate.function}\u0000${aggregate.sourceId ?? ""}\u0000${aggregate.column ?? ""}`;
}

export function joinTypeLabel(type: VisualJoinType): string {
  return JOIN_TYPE_LABELS[type];
}

export function joinedSourceIds(definition: VisualQueryDefinition): Set<string> {
  const joined = new Set<string>();

  if (definition.sources[0]) {
    joined.add(definition.sources[0].id);
  }

  for (const join of definition.joins) {
    if (!joined.has(join.leftSourceId)) {
      break;
    }

    joined.add(join.rightSourceId);
  }

  return joined;
}

export function unjoinedSources(definition: VisualQueryDefinition): VisualSource[] {
  const joined = joinedSourceIds(definition);

  return definition.sources.filter((source) => !joined.has(source.id));
}

export function addJoin(
  definition: VisualQueryDefinition,
  join: VisualJoin,
): VisualQueryDefinition {
  return { ...definition, joins: [...definition.joins, join] };
}

export function updateJoinType(
  definition: VisualQueryDefinition,
  joinId: string,
  type: VisualJoinType,
): VisualQueryDefinition {
  return {
    ...definition,
    joins: definition.joins.map((join) =>
      join.id === joinId
        ? {
            ...join,
            type,
            conditions: type === "cross" ? [] : join.conditions,
          }
        : join,
    ),
  };
}

export function removeJoin(
  definition: VisualQueryDefinition,
  joinId: string,
): VisualQueryDefinition {
  return { ...definition, joins: definition.joins.filter((join) => join.id !== joinId) };
}

export function addJoinCondition(
  definition: VisualQueryDefinition,
  joinId: string,
  condition: Omit<VisualJoinCondition, "id">,
): VisualQueryDefinition {
  return {
    ...definition,
    joins: definition.joins.map((join) =>
      join.id === joinId
        ? {
            ...join,
            conditions: [...join.conditions, { ...condition, id: newId() }],
          }
        : join,
    ),
  };
}

export function removeJoinCondition(
  definition: VisualQueryDefinition,
  joinId: string,
  conditionId: string,
): VisualQueryDefinition {
  return {
    ...definition,
    joins: definition.joins.map((join) =>
      join.id === joinId
        ? { ...join, conditions: join.conditions.filter((entry) => entry.id !== conditionId) }
        : join,
    ),
  };
}

export interface JoinSuggestionColumn {
  leftColumn: string;
  rightColumn: string;
}

export interface JoinSuggestion {
  key: string;
  foreignKeyName: string;
  constraint: string;
  leftSourceId: string;
  rightSourceId: string;
  conditions: JoinSuggestionColumn[];
}

function sourceMatches(
  source: VisualSource | undefined,
  schema: string,
  relation: string,
): boolean {
  return source?.schema === schema && source.relation === relation;
}

/**
 * Discover joins from PostgreSQL foreign keys. A new table can point to a
 * joined table, or a joined table can point to the new table.
 */
export function suggestedJoins(
  definition: VisualQueryDefinition,
  structures: Record<string, RelationStructure | undefined>,
): JoinSuggestion[] {
  const joined = joinedSourceIds(definition);
  const suggestions: JoinSuggestion[] = [];
  const seen = new Set<string>();

  const addSuggestion = (
    foreignKey: RelationStructure["foreignKeys"][number],
    leftSourceId: string,
    rightSourceId: string,
    pairs: Array<{ leftColumn: string; rightColumn: string }>,
  ) => {
    const suggestionKey = `${foreignKey.name}\u0000${leftSourceId}\u0000${rightSourceId}`;

    if (seen.has(suggestionKey)) {
      return;
    }

    const conditions = pairs.filter(
      (pair) => pair.leftColumn.length > 0 && pair.rightColumn.length > 0,
    );

    if (conditions.length === 0) {
      return;
    }

    seen.add(suggestionKey);
    suggestions.push({
      key: suggestionKey,
      foreignKeyName: foreignKey.name,
      constraint: foreignKey.name,
      leftSourceId,
      rightSourceId,
      conditions,
    });
  };

  for (const source of definition.sources) {
    if (joined.has(source.id)) {
      continue;
    }

    const sourceStructure = structures[source.id];

    for (const other of definition.sources) {
      if (!joined.has(other.id)) {
        continue;
      }

      const otherStructure = structures[other.id];

      // The new table points at a table that is already joined.
      for (const foreignKey of sourceStructure?.foreignKeys ?? []) {
        if (
          !sourceMatches(source, foreignKey.sourceSchema, foreignKey.sourceRelation) ||
          !sourceMatches(other, foreignKey.referencedSchema, foreignKey.referencedRelation)
        ) {
          continue;
        }

        addSuggestion(
          foreignKey,
          other.id,
          source.id,
          foreignKey.sourceColumns.map((column, index) => ({
            leftColumn: foreignKey.referencedColumns[index] ?? "",
            rightColumn: column,
          })),
        );
      }

      // A table that is already joined points at the new table.
      for (const foreignKey of otherStructure?.foreignKeys ?? []) {
        if (
          !sourceMatches(other, foreignKey.sourceSchema, foreignKey.sourceRelation) ||
          !sourceMatches(source, foreignKey.referencedSchema, foreignKey.referencedRelation)
        ) {
          continue;
        }

        addSuggestion(
          foreignKey,
          other.id,
          source.id,
          foreignKey.referencedColumns.map((column, index) => ({
            leftColumn: foreignKey.sourceColumns[index] ?? "",
            rightColumn: column,
          })),
        );
      }
    }
  }

  return suggestions;
}

export function joinFromSuggestion(
  definition: VisualQueryDefinition,
  suggestion: JoinSuggestion,
): VisualQueryDefinition {
  const join: VisualJoin = {
    id: newId(),
    type: "inner",
    leftSourceId: suggestion.leftSourceId,
    rightSourceId: suggestion.rightSourceId,
    conditions: suggestion.conditions.map((condition) => ({
      id: newId(),
      left: { sourceId: suggestion.leftSourceId, column: condition.leftColumn },
      right: { sourceId: suggestion.rightSourceId, column: condition.rightColumn },
      operator: "eq",
    })),
  };

  return addJoin(definition, join);
}

export function countConditions(node: VisualFilterNode): number {
  if (node.kind === "condition") {
    return 1;
  }

  return node.children.reduce((total, child) => total + countConditions(child), 0);
}

export function filterDepth(node: VisualFilterNode): number {
  if (node.kind === "condition") {
    return 1;
  }

  return 1 + Math.max(0, ...node.children.map((child) => filterDepth(child)));
}

function mapFilterNode(
  node: VisualFilterNode,
  nodeId: string,
  update: (node: VisualFilterNode) => VisualFilterNode,
): VisualFilterNode {
  if (node.id === nodeId) {
    return update(node);
  }

  if (node.kind === "group") {
    return {
      ...node,
      children: node.children.map((child) => mapFilterNode(child, nodeId, update)),
    };
  }

  return node;
}

export function addFilterCondition(
  definition: VisualQueryDefinition,
  groupId: string,
  reference: VisualColumnRef,
): VisualQueryDefinition {
  const condition: VisualFilterCondition = {
    kind: "condition",
    id: newId(),
    column: reference,
    operator: "eq",
    value: "",
    values: [],
    upperValue: null,
  };

  return {
    ...definition,
    where: mapFilterNode(definition.where, groupId, (node) =>
      node.kind === "group" ? { ...node, children: [...node.children, condition] } : node,
    ) as VisualFilterGroup,
  };
}

export function addFilterGroup(
  definition: VisualQueryDefinition,
  groupId: string,
): VisualQueryDefinition {
  return {
    ...definition,
    where: mapFilterNode(definition.where, groupId, (node) =>
      node.kind === "group"
        ? { ...node, children: [...node.children, createFilterGroup("or")] }
        : node,
    ) as VisualFilterGroup,
  };
}

export function updateFilterNode(
  definition: VisualQueryDefinition,
  nodeId: string,
  update: (node: VisualFilterNode) => VisualFilterNode,
): VisualQueryDefinition {
  return {
    ...definition,
    where: mapFilterNode(definition.where, nodeId, update) as VisualFilterGroup,
  };
}

export function removeFilterNode(
  definition: VisualQueryDefinition,
  nodeId: string,
): VisualQueryDefinition {
  const remove = (node: VisualFilterNode): VisualFilterNode | null => {
    if (node.id === nodeId) {
      return null;
    }

    if (node.kind === "group") {
      return {
        ...node,
        children: node.children
          .map((child) => remove(child))
          .filter((child): child is VisualFilterNode => child !== null),
      };
    }

    return node;
  };
  const next = remove(definition.where);

  return {
    ...definition,
    where: next && next.kind === "group" ? next : createFilterGroup(definition.where.combinator),
  };
}

export function filterConditionValues(
  condition: Pick<VisualFilterCondition, "operator" | "value" | "values" | "upperValue">,
): { value: VisualScalar | null; values: VisualScalar[]; upperValue: VisualScalar | null } {
  return {
    value: condition.value,
    values: condition.values,
    upperValue: condition.upperValue,
  };
}

export function updateFilterCondition(
  definition: VisualQueryDefinition,
  conditionId: string,
  patch: Partial<Omit<VisualFilterCondition, "kind" | "id">>,
): VisualQueryDefinition {
  return updateFilterNode(definition, conditionId, (node) =>
    node.kind === "condition" ? { ...node, ...patch } : node,
  );
}

export function toggleGroupBy(
  definition: VisualQueryDefinition,
  reference: VisualColumnRef,
): VisualQueryDefinition {
  const exists = definition.groupBy.some(
    (entry) => entry.sourceId === reference.sourceId && entry.column === reference.column,
  );

  return {
    ...definition,
    groupBy: exists
      ? definition.groupBy.filter(
          (entry) => entry.sourceId !== reference.sourceId || entry.column !== reference.column,
        )
      : [...definition.groupBy, reference],
  };
}

export function addHaving(
  definition: VisualQueryDefinition,
  aggregate: VisualAggregate,
): VisualQueryDefinition {
  const condition: VisualHavingCondition = {
    id: newId(),
    aggregate,
    operator: "gt",
    value: 0,
    values: [],
    upperValue: null,
  };

  return { ...definition, having: [...definition.having, condition] };
}

export function updateHaving(
  definition: VisualQueryDefinition,
  conditionId: string,
  patch: Partial<Omit<VisualHavingCondition, "id">>,
): VisualQueryDefinition {
  return {
    ...definition,
    having: definition.having.map((condition) =>
      condition.id === conditionId ? { ...condition, ...patch } : condition,
    ),
  };
}

export function removeHaving(
  definition: VisualQueryDefinition,
  conditionId: string,
): VisualQueryDefinition {
  return { ...definition, having: definition.having.filter((entry) => entry.id !== conditionId) };
}

export function addColumnSort(
  definition: VisualQueryDefinition,
  reference: VisualColumnRef,
): VisualQueryDefinition {
  if (
    definition.orderBy.some(
      (sort) =>
        sort.kind === "column" &&
        sort.column?.sourceId === reference.sourceId &&
        sort.column.column === reference.column,
    )
  ) {
    return definition;
  }

  const sort: VisualSortItem = {
    id: newId(),
    kind: "column",
    column: reference,
    aggregate: null,
    direction: "asc",
    nulls: "default",
  };

  return { ...definition, orderBy: [...definition.orderBy, sort] };
}

export function addAggregateSort(
  definition: VisualQueryDefinition,
  aggregate: VisualAggregate,
): VisualQueryDefinition {
  if (
    definition.orderBy.some(
      (sort) =>
        sort.kind === "aggregate" &&
        sort.aggregate !== null &&
        aggregateKey(sort.aggregate) === aggregateKey(aggregate),
    )
  ) {
    return definition;
  }

  const sort: VisualSortItem = {
    id: newId(),
    kind: "aggregate",
    column: null,
    aggregate,
    direction: "asc",
    nulls: "default",
  };

  return { ...definition, orderBy: [...definition.orderBy, sort] };
}

export function updateSort(
  definition: VisualQueryDefinition,
  sortId: string,
  patch: Partial<Pick<VisualSortItem, "direction" | "nulls">>,
): VisualQueryDefinition {
  return {
    ...definition,
    orderBy: definition.orderBy.map((sort) => (sort.id === sortId ? { ...sort, ...patch } : sort)),
  };
}

export function moveSort(
  definition: VisualQueryDefinition,
  sortId: string,
  direction: -1 | 1,
): VisualQueryDefinition {
  const index = definition.orderBy.findIndex((sort) => sort.id === sortId);
  const target = index + direction;

  if (index < 0 || target < 0 || target >= definition.orderBy.length) {
    return definition;
  }

  const orderBy = [...definition.orderBy];
  const current = orderBy[index];
  const other = orderBy[target];

  if (!current || !other) {
    return definition;
  }

  orderBy[index] = other;
  orderBy[target] = current;

  return { ...definition, orderBy };
}

export function removeSort(
  definition: VisualQueryDefinition,
  sortId: string,
): VisualQueryDefinition {
  return { ...definition, orderBy: definition.orderBy.filter((sort) => sort.id !== sortId) };
}

export function paginationLabel(definition: VisualQueryDefinition): string | null {
  const parts: string[] = [];

  if (definition.limit !== null) {
    parts.push(`LIMIT ${definition.limit}`);
  }

  if (definition.offset !== null) {
    parts.push(`OFFSET ${definition.offset}`);
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}

export function definitionHasContent(definition: VisualQueryDefinition): boolean {
  return (
    definition.sources.length > 0 ||
    definition.select.length > 0 ||
    definition.joins.length > 0 ||
    countConditions(definition.where) > 0 ||
    definition.groupBy.length > 0 ||
    definition.having.length > 0 ||
    definition.orderBy.length > 0 ||
    definition.limit !== null ||
    definition.offset !== null
  );
}

export function definitionSignature(name: string, definition: VisualQueryDefinition): string {
  return JSON.stringify({ name, definition });
}

export function savedSignature(query: SavedVisualQuery): string {
  return definitionSignature(query.name, query.definition);
}

export function autoLayout(definition: VisualQueryDefinition): VisualQueryDefinition {
  if (definition.sources.length === 0) {
    return definition;
  }

  const base = definition.sources[0];

  if (!base) {
    return definition;
  }

  const depth = new Map<string, number>([[base.id, 0]]);
  const queue = [base.id];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current) {
      break;
    }

    const currentDepth = depth.get(current) ?? 0;

    for (const join of definition.joins) {
      if (join.leftSourceId !== current || depth.has(join.rightSourceId)) {
        continue;
      }

      depth.set(join.rightSourceId, currentDepth + 1);
      queue.push(join.rightSourceId);
    }
  }

  const maxDepth = Math.max(...definition.sources.map((source) => depth.get(source.id) ?? 0));
  const rows = new Map<number, number>();

  return {
    ...definition,
    sources: definition.sources.map((source) => {
      const sourceDepth = depth.get(source.id) ?? maxDepth + 1;
      const row = rows.get(sourceDepth) ?? 0;

      rows.set(sourceDepth, row + 1);

      return {
        ...source,
        position: { x: 40 + sourceDepth * 340, y: 40 + row * 300 },
      };
    }),
  };
}

/** Read the column list for a source from the loaded relation structure. */
export function sourceColumns(
  structures: Record<string, RelationStructure | undefined>,
  sourceId: string,
): RelationStructure["columns"] {
  return structures[sourceId]?.columns ?? [];
}

export function columnTypeLabel(columns: RelationStructure["columns"], columnName: string): string {
  return columns.find((column) => column.name === columnName)?.dataType ?? "unknown";
}

export function filterValueText(value: VisualScalar | null): string {
  if (value === null) {
    return "";
  }

  return String(value);
}
