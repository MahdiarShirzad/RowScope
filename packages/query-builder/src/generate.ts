import type {
  GeneratedVisualSql,
  VisualAggregate,
  VisualColumnRef,
  VisualFilterCondition,
  VisualFilterGroup,
  VisualFilterNode,
  VisualHavingCondition,
  VisualJoin,
  VisualQueryDefinition,
  VisualScalar,
  VisualSelectItem,
  VisualSortItem,
  VisualSource,
} from "@rowscope/shared-types";

/** A safe generation failure. Messages never contain SQL text or values. */
export class VisualSqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VisualSqlError";
  }
}

const COMPARISON_SQL = {
  eq: "=",
  neq: "<>",
  lt: "<",
  lte: "<=",
  gt: ">",
  gte: ">=",
} as const;

const JOIN_SQL = {
  inner: "INNER JOIN",
  left: "LEFT JOIN",
  right: "RIGHT JOIN",
  full: "FULL OUTER JOIN",
  cross: "CROSS JOIN",
} as const;

/** Quote one PostgreSQL identifier. Embedded quotes are doubled. */
export function quoteIdentifier(identifier: string): string {
  if (identifier.length === 0) {
    throw new VisualSqlError("An identifier is empty.");
  }

  if (identifier.includes("\0")) {
    throw new VisualSqlError("An identifier contains a NUL character.");
  }

  return `"${identifier.replaceAll('"', '""')}"`;
}

export function visualSourceAlias(source: VisualSource): string {
  return source.alias ?? source.relation;
}

function sourceMap(definition: VisualQueryDefinition): Map<string, VisualSource> {
  const sources = new Map<string, VisualSource>();
  const relations = new Set<string>();
  const aliases = new Set<string>();

  for (const source of definition.sources) {
    if (sources.has(source.id)) {
      throw new VisualSqlError("A table is listed twice on the canvas.");
    }

    const relationKey = `${source.schema}\u0000${source.relation}`;

    if (relations.has(relationKey)) {
      throw new VisualSqlError(`Table "${source.schema}.${source.relation}" is added twice.`);
    }

    const alias = visualSourceAlias(source);

    if (aliases.has(alias)) {
      throw new VisualSqlError(`The table alias "${alias}" is used twice.`);
    }

    sources.set(source.id, source);
    relations.add(relationKey);
    aliases.add(alias);
  }

  return sources;
}

function sourceReference(
  sources: Map<string, VisualSource>,
  sourceId: string,
  label: string,
): VisualSource {
  const source = sources.get(sourceId);

  if (!source) {
    throw new VisualSqlError(`${label} refers to a table that is not on the canvas.`);
  }

  return source;
}

function qualifiedSource(source: VisualSource): string {
  return `${quoteIdentifier(source.schema)}.${quoteIdentifier(source.relation)}`;
}

function columnSql(
  sources: Map<string, VisualSource>,
  reference: VisualColumnRef,
  label: string,
): string {
  const source = sourceReference(sources, reference.sourceId, label);

  if (reference.column.length === 0) {
    throw new VisualSqlError(`${label} has an empty column name.`);
  }

  return `${quoteIdentifier(visualSourceAlias(source))}.${quoteIdentifier(reference.column)}`;
}

function aggregateSql(
  sources: Map<string, VisualSource>,
  aggregate: VisualAggregate,
  label: string,
): string {
  const functions: Record<VisualAggregate["function"], string> = {
    count: "COUNT",
    sum: "SUM",
    avg: "AVG",
    min: "MIN",
    max: "MAX",
  };
  const name = functions[aggregate.function];

  if (!name) {
    throw new VisualSqlError(`${label} uses an unsupported aggregate.`);
  }

  if (aggregate.sourceId === null && aggregate.column === null) {
    if (aggregate.function !== "count") {
      throw new VisualSqlError(`${label} needs a column.`);
    }

    return "COUNT(*)";
  }

  if (aggregate.sourceId === null || aggregate.column === null) {
    throw new VisualSqlError(`${label} needs both a source and a column.`);
  }

  return `${name}(${columnSql(
    sources,
    { sourceId: aggregate.sourceId, column: aggregate.column },
    label,
  )})`;
}

function selectExpression(sources: Map<string, VisualSource>, item: VisualSelectItem): string {
  const expression =
    item.kind === "column"
      ? columnSql(sources, item.column, "A selected column")
      : aggregateSql(sources, item.aggregate, "A selected aggregate");

  return item.alias === null ? expression : `${expression} AS ${quoteIdentifier(item.alias)}`;
}

function bind(
  parameters: VisualScalar[],
  value: VisualScalar | null | undefined,
  label: string,
): string {
  if (value === null || value === undefined) {
    throw new VisualSqlError(`${label} needs a value.`);
  }

  if (typeof value === "string" && value.length > 4000) {
    throw new VisualSqlError(`${label} has a value that is too long.`);
  }

  parameters.push(value);

  return `$${parameters.length}`;
}

interface RenderedConditionFields {
  operator: VisualFilterCondition["operator"];
  value: VisualFilterCondition["value"];
  values: VisualFilterCondition["values"];
  upperValue: VisualFilterCondition["upperValue"];
}

function conditionSql(
  expression: string,
  condition: RenderedConditionFields,
  parameters: VisualScalar[],
  label: string,
): string {
  const { operator } = condition;

  if (operator === "is_null") {
    return `${expression} IS NULL`;
  }

  if (operator === "is_not_null") {
    return `${expression} IS NOT NULL`;
  }

  if (operator === "in" || operator === "not_in") {
    if (condition.values.length === 0) {
      throw new VisualSqlError(`${label} needs at least one value.`);
    }

    const placeholders = condition.values.map((value) => bind(parameters, value, label)).join(", ");

    return `${expression} ${operator === "in" ? "IN" : "NOT IN"} (${placeholders})`;
  }

  if (operator === "between") {
    const lower = bind(parameters, condition.value, label);
    const upper = bind(parameters, condition.upperValue, label);

    return `${expression} BETWEEN ${lower} AND ${upper}`;
  }

  if (operator === "like" || operator === "ilike") {
    if (typeof condition.value !== "string") {
      throw new VisualSqlError(`${label} needs a text pattern.`);
    }

    return `${expression} ${operator === "like" ? "LIKE" : "ILIKE"} ${bind(
      parameters,
      condition.value,
      label,
    )}`;
  }

  const comparison = COMPARISON_SQL[operator];

  if (!comparison) {
    throw new VisualSqlError(`${label} uses an unsupported operator.`);
  }

  return `${expression} ${comparison} ${bind(parameters, condition.value, label)}`;
}

function groupParts(
  group: VisualFilterGroup,
  sources: Map<string, VisualSource>,
  parameters: VisualScalar[],
): string[] {
  return group.children
    .map((child) => filterNodeSql(child, sources, parameters))
    .filter((part): part is string => part !== null);
}

function filterNodeSql(
  node: VisualFilterNode,
  sources: Map<string, VisualSource>,
  parameters: VisualScalar[],
): string | null {
  if (node.kind === "condition") {
    return conditionSql(columnSql(sources, node.column, "A filter"), node, parameters, "A filter");
  }

  const parts = groupParts(node, sources, parameters);

  if (parts.length === 0) {
    return null;
  }

  if (parts.length === 1) {
    return parts[0] ?? null;
  }

  return `(${parts.join(node.combinator === "and" ? " AND " : " OR ")})`;
}

/** The root group joins its children without one extra pair of parentheses. */
function whereSql(
  group: VisualFilterGroup,
  sources: Map<string, VisualSource>,
  parameters: VisualScalar[],
): string | null {
  const parts = groupParts(group, sources, parameters);

  if (parts.length === 0) {
    return null;
  }

  return parts.join(group.combinator === "and" ? " AND " : " OR ");
}

function joinConditionSql(
  condition: VisualJoin["conditions"][number],
  join: VisualJoin,
  sources: Map<string, VisualSource>,
): string {
  if (
    condition.left.sourceId !== join.leftSourceId ||
    condition.right.sourceId !== join.rightSourceId
  ) {
    throw new VisualSqlError("A join condition refers to the wrong table.");
  }

  const left = columnSql(sources, condition.left, "A join condition");
  const right = columnSql(sources, condition.right, "A join condition");

  return `${left} ${COMPARISON_SQL[condition.operator]} ${right}`;
}

function sortSql(sources: Map<string, VisualSource>, sort: VisualSortItem): string {
  const expression =
    sort.kind === "column"
      ? columnSql(sources, sort.column ?? { sourceId: "", column: "" }, "A sort")
      : aggregateSql(
          sources,
          sort.aggregate ?? { function: "count", sourceId: null, column: null },
          "A sort",
        );
  const direction = sort.direction === "desc" ? "DESC" : "ASC";
  const nulls =
    sort.nulls === "first" ? " NULLS FIRST" : sort.nulls === "last" ? " NULLS LAST" : "";

  return `${expression} ${direction}${nulls}`;
}

/**
 * Turn a validated visual definition into deterministic PostgreSQL SQL.
 *
 * Every user value becomes a `$n` parameter. Identifiers are always quoted.
 * The function is pure, so the browser preview and the server execution use
 * exactly the same text.
 */
export function generateVisualSql(definition: VisualQueryDefinition): GeneratedVisualSql {
  if (definition.sources.length === 0) {
    throw new VisualSqlError("Add at least one table.");
  }

  if (definition.select.length === 0) {
    throw new VisualSqlError("Select at least one column or aggregate.");
  }

  const sources = sourceMap(definition);
  const base = definition.sources[0];

  if (!base) {
    throw new VisualSqlError("Add at least one table.");
  }

  const parameters: VisualScalar[] = [];
  const select = definition.select.map((item) => selectExpression(sources, item));
  const joined = new Set<string>([base.id]);
  const joins: string[] = [];
  const aliases = new Set<string>();

  for (const item of definition.select) {
    if (item.alias !== null) {
      if (aliases.has(item.alias)) {
        throw new VisualSqlError(`The output alias "${item.alias}" is used twice.`);
      }

      aliases.add(item.alias);
    }
  }

  for (const join of definition.joins) {
    sourceReference(sources, join.leftSourceId, "A join");
    const source = sourceReference(sources, join.rightSourceId, "A join");

    if (joined.has(source.id)) {
      throw new VisualSqlError(`Table "${source.relation}" is joined twice.`);
    }

    if (!joined.has(join.leftSourceId)) {
      throw new VisualSqlError("Join tables in the order they appear in the query.");
    }

    if (join.type === "cross") {
      if (join.conditions.length > 0) {
        throw new VisualSqlError("A CROSS JOIN cannot have conditions.");
      }

      joins.push(
        `CROSS JOIN ${qualifiedSource(source)} AS ${quoteIdentifier(visualSourceAlias(source))}`,
      );
    } else {
      if (join.conditions.length === 0) {
        throw new VisualSqlError(`The join to "${source.relation}" needs a condition.`);
      }

      const conditions = join.conditions.map((condition) =>
        joinConditionSql(condition, join, sources),
      );

      joins.push(
        `${JOIN_SQL[join.type]} ${qualifiedSource(source)} AS ${quoteIdentifier(
          visualSourceAlias(source),
        )} ON ${conditions.join(" AND ")}`,
      );
    }

    joined.add(source.id);
  }

  for (const source of definition.sources) {
    if (!joined.has(source.id)) {
      throw new VisualSqlError(`Table "${source.relation}" is not joined to the query.`);
    }
  }

  const lines = [
    "SELECT",
    ...select.map((expression, index) => `  ${expression}${index < select.length - 1 ? "," : ""}`),
  ];

  lines.push(
    `FROM ${qualifiedSource(base)} AS ${quoteIdentifier(visualSourceAlias(base))}`,
    ...joins,
  );

  const where = whereSql(definition.where, sources, parameters);

  if (where !== null) {
    lines.push(`WHERE ${where}`);
  }

  if (definition.groupBy.length > 0) {
    lines.push(
      `GROUP BY ${definition.groupBy
        .map((reference) => columnSql(sources, reference, "A grouping"))
        .join(", ")}`,
    );
  }

  if (definition.having.length > 0) {
    const having = definition.having.map((condition: VisualHavingCondition) =>
      conditionSql(
        aggregateSql(sources, condition.aggregate, "A HAVING condition"),
        condition,
        parameters,
        "A HAVING condition",
      ),
    );

    lines.push(`HAVING ${having.join(" AND ")}`);
  }

  if (definition.orderBy.length > 0) {
    lines.push(`ORDER BY ${definition.orderBy.map((sort) => sortSql(sources, sort)).join(", ")}`);
  }

  if (definition.limit !== null) {
    if (!Number.isInteger(definition.limit) || definition.limit < 1) {
      throw new VisualSqlError("LIMIT must be a positive integer.");
    }

    lines.push(`LIMIT ${definition.limit}`);
  }

  if (definition.offset !== null) {
    if (!Number.isInteger(definition.offset) || definition.offset < 0) {
      throw new VisualSqlError("OFFSET must be zero or a positive integer.");
    }

    lines.push(`OFFSET ${definition.offset}`);
  }

  return { sql: lines.join("\n"), parameters };
}
