import type {
  DataCellValue,
  DataFilter,
  DataFilterOperator,
  DataFilterMode,
  DataOrderingMode,
  DataSort,
  RelationColumn,
  RelationKind,
} from "@rowscope/shared-types";
import { columnCategory, filterOperatorsFor, type ColumnCategory } from "@rowscope/shared-types";

/**
 * SQL construction for read-only record browsing.
 *
 * Identifiers come from validated catalog metadata and are quoted with
 * `quoteIdentifier`. Every value is a bound parameter. User text never becomes
 * SQL text, and identifiers are never accepted from the request unchecked.
 */

/** A request detail that cannot be turned into a safe query. */
export class DataQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataQueryError";
  }
}

/** Accumulates positional parameters for one statement. */
export class SqlParameters {
  readonly values: unknown[] = [];

  add(value: unknown): string {
    this.values.push(value);

    return `$${this.values.length}`;
  }
}

/** Quote a PostgreSQL identifier, rejecting NUL. */
export function quoteIdentifier(identifier: string): string {
  if (identifier.length === 0 || identifier.includes("\0")) {
    throw new DataQueryError("The requested identifier is not valid.");
  }

  return `"${identifier.replace(/"/g, '""')}"`;
}

export function quoteRelation(schema: string, relation: string): string {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(relation)}`;
}

/** Escape LIKE wildcards so a literal substring match stays literal. */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

const LIKE_ESCAPE = "ESCAPE '\\'";

/**
 * Build one filter predicate. The operator is checked again here so an
 * unlisted combination can never reach SQL, even if a caller skips validation.
 */
export function buildFilterCondition(
  filter: DataFilter,
  category: ColumnCategory,
  params: SqlParameters,
): string {
  const column = quoteIdentifier(filter.column);
  const allowed = filterOperatorsFor(category);

  if (!allowed.includes(filter.operator)) {
    throw new DataQueryError(`The operator "${filter.operator}" cannot be applied to this column.`);
  }

  const operator: DataFilterOperator = filter.operator;
  const value = filter.value;

  switch (operator) {
    case "is_null":
      return `${column} IS NULL`;
    case "is_not_null":
      return `${column} IS NOT NULL`;
    case "is_empty":
      return category === "array" ? `cardinality(${column}) = 0` : `${column} = ''::text`;
    case "is_not_empty":
      return category === "array" ? `cardinality(${column}) > 0` : `${column} <> ''::text`;
    default:
      break;
  }

  if (value === undefined) {
    throw new DataQueryError(`A value is required for the "${operator}" operator.`);
  }

  switch (operator) {
    case "eq":
      return `${column} = ${params.add(value)}`;
    case "neq":
      return `${column} <> ${params.add(value)}`;
    case "lt":
      return `${column} < ${params.add(value)}`;
    case "lte":
      return `${column} <= ${params.add(value)}`;
    case "gt":
      return `${column} > ${params.add(value)}`;
    case "gte":
      return `${column} >= ${params.add(value)}`;
    case "in":
    case "not_in": {
      if (!Array.isArray(value) || value.length === 0) {
        throw new DataQueryError("The in/not-in operators need at least one value.");
      }

      return operator === "in"
        ? `${column} = ANY(${params.add(value)})`
        : `${column} <> ALL(${params.add(value)})`;
    }
    case "contains":
    case "not_contains":
    case "starts_with":
    case "ends_with": {
      if (typeof value !== "string") {
        throw new DataQueryError(`The "${operator}" operator needs a text value.`);
      }

      const escaped = escapeLikePattern(value);
      const pattern =
        operator === "starts_with"
          ? `${escaped}%`
          : operator === "ends_with"
            ? `%${escaped}`
            : `%${escaped}%`;
      const predicate = `${column}::text ILIKE ${params.add(pattern)} ${LIKE_ESCAPE}`;

      return operator === "not_contains" ? `NOT (${predicate})` : predicate;
    }
    case "json_contains": {
      if (typeof value !== "string" || value.length === 0) {
        throw new DataQueryError("JSON containment needs a JSON value.");
      }

      return `(${column})::jsonb @> ${params.add(value)}::jsonb`;
    }
    case "array_contains": {
      if (!Array.isArray(value) || value.length === 0) {
        throw new DataQueryError("Array containment needs at least one value.");
      }

      return `${column} @> ${params.add(value)}`;
    }
    default:
      throw new DataQueryError("The requested filter operator is not supported.");
  }
}

export interface SearchSpec {
  value: string;
  /** Validated column metadata for the columns that participate in search. */
  columns: RelationColumn[];
}

/** Combine filters and search with the requested AND/OR behavior. */
export function buildWhereClause(
  filters: Array<{ filter: DataFilter; category: ColumnCategory }>,
  search: SearchSpec | null,
  mode: DataFilterMode,
  params: SqlParameters,
): string {
  const conditions: string[] = [];

  for (const { filter, category } of filters) {
    conditions.push(`(${buildFilterCondition(filter, category, params)})`);
  }

  if (search && search.value.length > 0 && search.columns.length > 0) {
    const pattern = `%${escapeLikePattern(search.value)}%`;
    const parameter = params.add(pattern);
    const parts = search.columns.map(
      (column) => `${quoteIdentifier(column.name)}::text ILIKE ${parameter} ${LIKE_ESCAPE}`,
    );

    conditions.push(`(${parts.join(" OR ")})`);
  }

  if (conditions.length === 0) {
    return "";
  }

  return ` WHERE ${conditions.join(mode === "any" ? " OR " : " AND ")}`;
}

/** The `xmin` token is returned beside values, never inside them. */
export const ROW_VERSION_ALIAS = "__rowscope_version";
export const ROW_VERSION_SELECT = `xmin::text AS "${ROW_VERSION_ALIAS}"`;

const PHYSICAL_TIE_BREAKER = "ctid";

const PHYSICAL_KINDS: RelationKind[] = ["table", "materialized_view"];

export interface OrderByResult {
  sql: string;
  appliedSort: DataSort[];
  tieBreakerColumns: string[];
  mode: DataOrderingMode;
  stable: boolean;
}

/**
 * Build ORDER BY with a deterministic tie-breaker. Primary keys are used first;
 * physical tables fall back to `ctid`. Views without a key get no guarantee and
 * say so, instead of pretending the order is stable.
 */
export function buildOrderBy(
  requested: DataSort[],
  primaryKeyColumns: string[],
  kind: RelationKind,
): OrderByResult {
  const appliedSort: DataSort[] = [];
  const seen = new Set<string>();

  for (const sort of requested) {
    if (seen.has(sort.column)) {
      continue;
    }

    seen.add(sort.column);
    appliedSort.push(sort);
  }

  const tieBreakerColumns: string[] = [];

  for (const column of primaryKeyColumns) {
    if (seen.has(column)) {
      continue;
    }

    seen.add(column);
    tieBreakerColumns.push(column);
    appliedSort.push({ column, direction: "asc" });
  }

  let mode: DataOrderingMode = "primary_key";
  let stable = true;
  // A requested sort that already contains every key column is unique on its own.
  const coversPrimaryKey =
    primaryKeyColumns.length > 0 && primaryKeyColumns.every((column) => seen.has(column));

  if (tieBreakerColumns.length === 0 && !coversPrimaryKey) {
    if (PHYSICAL_KINDS.includes(kind)) {
      // `ctid` is unique per stored row version, so paging stays deterministic
      // while the data does not change. It is not a durable row identity.
      tieBreakerColumns.push(PHYSICAL_TIE_BREAKER);
      appliedSort.push({ column: PHYSICAL_TIE_BREAKER, direction: "asc" });
      mode = "physical";
    } else {
      // Views and foreign tables expose no unique key here.
      mode = "unstable";
      stable = false;
    }
  }

  const sql = appliedSort
    .map((sort) => {
      const column =
        sort.column === PHYSICAL_TIE_BREAKER ? PHYSICAL_TIE_BREAKER : quoteIdentifier(sort.column);

      return `${column} ${sort.direction === "desc" ? "DESC" : "ASC"}`;
    })
    .join(", ");

  return { sql, appliedSort, tieBreakerColumns, mode, stable };
}

/**
 * Select only the requested columns. Complex types are converted to a stable
 * text or JSON shape so precision and binary content survive the wire.
 */
export function selectExpression(column: RelationColumn): string {
  const identifier = quoteIdentifier(column.name);
  const alias = quoteIdentifier(column.name);
  const category = columnCategory(column);

  switch (category) {
    case "binary":
      // Preserve SQL NULL instead of turning it into a descriptor object.
      return (
        `CASE WHEN ${identifier} IS NULL THEN NULL ELSE ` +
        `json_build_object('$type', 'bytea', ` +
        `'byteLength', octet_length(${identifier}), ` +
        `'previewBase64', encode(substring(${identifier} from 1 for 32), 'base64')) END AS ${alias}`
      );
    case "array":
      return `to_jsonb(${identifier}) AS ${alias}`;
    case "json":
    case "date":
    case "time":
    case "timestamp":
    case "timestamptz":
      return `${identifier}::text AS ${alias}`;
    default:
      return `${identifier} AS ${alias}`;
  }
}

export interface RowsStatement {
  text: string;
  values: unknown[];
}

export function buildRowsStatement(options: {
  schema: string;
  relation: string;
  columns: RelationColumn[];
  whereSql: string;
  orderSql: string;
  params: SqlParameters;
  limit: number;
  offset: number;
  /** Include the `xmin` token for editable relations. */
  includeVersion?: boolean;
}): RowsStatement {
  const { params } = options;
  const selection = [
    ...options.columns.map(selectExpression),
    ...(options.includeVersion ? [ROW_VERSION_SELECT] : []),
  ].join(", ");
  const where = options.whereSql;
  const order = options.orderSql.length > 0 ? ` ORDER BY ${options.orderSql}` : "";
  const limit = params.add(options.limit);
  const offset = params.add(options.offset);

  return {
    text:
      `SELECT ${selection} FROM ${quoteRelation(options.schema, options.relation)}` +
      `${where}${order} LIMIT ${limit} OFFSET ${offset}`,
    values: params.values,
  };
}

export function buildCountStatement(options: {
  schema: string;
  relation: string;
  whereSql: string;
  whereValues: unknown[];
}): RowsStatement {
  return {
    text:
      `SELECT count(*)::text AS count FROM ` +
      `${quoteRelation(options.schema, options.relation)}${options.whereSql}`,
    values: options.whereValues,
  };
}

function isBuffer(value: unknown): value is Buffer {
  return typeof Buffer !== "undefined" && Buffer.isBuffer(value);
}

/** Convert a driver value into a JSON-safe cell without losing precision. */
export function normalizeCell(value: unknown): DataCellValue {
  if (value === null || value === undefined) {
    return null;
  }

  if (isBuffer(value)) {
    return {
      $type: "bytea",
      byteLength: value.byteLength,
      previewBase64: value.subarray(0, 32).toString("base64"),
    };
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }

  if (value instanceof Date) {
    // A defensive fallback; temporal columns are selected as text.
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value === "boolean" || typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(normalizeCell);
  }

  if (typeof value === "object") {
    const record: Record<string, DataCellValue> = {};

    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      record[key] = normalizeCell(entry);
    }

    return record;
  }

  return String(value);
}
