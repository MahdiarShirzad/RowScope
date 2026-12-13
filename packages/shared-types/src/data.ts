/**
 * Read-only Data Browser contracts. Values originate from PostgreSQL rows;
 * nothing here represents an edit operation.
 */
import type { RelationColumn, RelationKind } from "./explorer.js";

export const DATA_FILTER_OPERATORS = [
  "eq",
  "neq",
  "lt",
  "lte",
  "gt",
  "gte",
  "is_null",
  "is_not_null",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "is_empty",
  "is_not_empty",
  "in",
  "not_in",
  "json_contains",
  "array_contains",
] as const;

export type DataFilterOperator = (typeof DATA_FILTER_OPERATORS)[number];

/** Combine every filter with AND (`all`) or with OR (`any`). */
export const DATA_FILTER_MODES = ["all", "any"] as const;
export type DataFilterMode = (typeof DATA_FILTER_MODES)[number];

export const DATA_SORT_DIRECTIONS = ["asc", "desc"] as const;
export type DataSortDirection = (typeof DATA_SORT_DIRECTIONS)[number];

export const DATA_COUNT_MODES = ["none", "estimate", "exact"] as const;
export type DataCountMode = (typeof DATA_COUNT_MODES)[number];

export const DATA_ORDERING_MODES = ["primary_key", "physical", "unstable"] as const;
export type DataOrderingMode = (typeof DATA_ORDERING_MODES)[number];

export interface DataSort {
  column: string;
  direction: DataSortDirection;
}

export type DataFilterValue = string | number | boolean | string[];

export interface DataFilter {
  column: string;
  operator: DataFilterOperator;
  /** Omitted only for `is_null` and `is_not_null`. */
  value?: DataFilterValue;
}

export const COLUMN_CATEGORIES = [
  "number",
  "bigint",
  "numeric",
  "boolean",
  "text",
  "date",
  "time",
  "timestamp",
  "timestamptz",
  "uuid",
  "json",
  "array",
  "binary",
  "network",
  "enum",
  "range",
  "other",
] as const;

export type ColumnCategory = (typeof COLUMN_CATEGORIES)[number];

/**
 * Classify a column from its catalog metadata. This is the single source of
 * truth for type-aware rendering, filter operators, and search participation.
 */
export function columnCategory(
  column: Pick<RelationColumn, "typeName" | "typeSchema" | "isArray" | "typeKind">,
): ColumnCategory {
  if (column.isArray) {
    return "array";
  }

  switch (column.typeName) {
    case "int2":
    case "int4":
    case "oid":
    case "float4":
    case "float8":
      return "number";
    case "int8":
      return "bigint";
    case "numeric":
      return "numeric";
    case "bool":
      return "boolean";
    case "text":
    case "varchar":
    case "bpchar":
    case "name":
    case "char":
    case "citext":
      return "text";
    case "date":
      return "date";
    case "time":
    case "timetz":
      return "time";
    case "timestamp":
      return "timestamp";
    case "timestamptz":
      return "timestamptz";
    case "uuid":
      return "uuid";
    case "json":
    case "jsonb":
      return "json";
    case "bytea":
      return "binary";
    case "inet":
    case "cidr":
    case "macaddr":
    case "macaddr8":
      return "network";
    default:
      break;
  }

  switch (column.typeKind) {
    case "enum":
      return "enum";
    case "range":
    case "multirange":
      return "range";
    default:
      return "other";
  }
}

const COMMON_OPERATORS: DataFilterOperator[] = ["eq", "neq", "is_null", "is_not_null"];
const RANGE_OPERATORS: DataFilterOperator[] = ["lt", "lte", "gt", "gte"];
const TEXT_OPERATORS: DataFilterOperator[] = [
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
];
const EMPTY_OPERATORS: DataFilterOperator[] = ["is_empty", "is_not_empty"];

const CATEGORY_OPERATORS: Record<ColumnCategory, DataFilterOperator[]> = {
  number: [...COMMON_OPERATORS, ...RANGE_OPERATORS, "in", "not_in"],
  bigint: [...COMMON_OPERATORS, ...RANGE_OPERATORS, "in", "not_in"],
  numeric: [...COMMON_OPERATORS, ...RANGE_OPERATORS, "in", "not_in"],
  boolean: [...COMMON_OPERATORS],
  text: [...COMMON_OPERATORS, ...TEXT_OPERATORS, ...EMPTY_OPERATORS, "in", "not_in"],
  date: [...COMMON_OPERATORS, ...RANGE_OPERATORS],
  time: [...COMMON_OPERATORS, ...RANGE_OPERATORS],
  timestamp: [...COMMON_OPERATORS, ...RANGE_OPERATORS],
  timestamptz: [...COMMON_OPERATORS, ...RANGE_OPERATORS],
  uuid: [...COMMON_OPERATORS, ...TEXT_OPERATORS, "in", "not_in"],
  json: ["is_null", "is_not_null", "json_contains"],
  array: ["is_null", "is_not_null", ...EMPTY_OPERATORS, "array_contains"],
  binary: ["is_null", "is_not_null"],
  network: [...COMMON_OPERATORS, ...TEXT_OPERATORS, "in", "not_in"],
  enum: [...COMMON_OPERATORS, ...TEXT_OPERATORS, "in", "not_in"],
  range: ["is_null", "is_not_null"],
  other: [...COMMON_OPERATORS],
};

/** Operators that can be applied to a column category. */
export function filterOperatorsFor(category: ColumnCategory): DataFilterOperator[] {
  return CATEGORY_OPERATORS[category];
}

/** Columns that participate in global text search by default. */
export function supportsTextSearch(category: ColumnCategory): boolean {
  return (
    category === "text" ||
    category === "uuid" ||
    category === "network" ||
    category === "enum" ||
    category === "bigint" ||
    category === "numeric" ||
    category === "number"
  );
}

/** A bytea cell. Binary content is never expanded inside the grid. */
export interface BinaryCellValue {
  $type: "bytea";
  byteLength: number;
  previewBase64: string;
}

export type DataCellObject = { [key: string]: DataCellValue };

export type DataCellValue =
  null | boolean | number | string | BinaryCellValue | DataCellValue[] | DataCellObject;

export interface DataRow {
  values: Record<string, DataCellValue>;
}

export interface DataTotal {
  mode: "estimated" | "exact";
  value: number;
}

export interface DataOrdering {
  mode: DataOrderingMode;
  /** False when equal values could appear on different pages. */
  stable: boolean;
  /** Columns appended to the requested sort to make paging deterministic. */
  tieBreakerColumns: string[];
}

export interface DataRowsResponse {
  schema: string;
  relation: string;
  kind: RelationKind;
  columns: RelationColumn[];
  rows: DataRow[];
  offset: number;
  limit: number;
  hasMore: boolean;
  /** Null means no count was requested or no reliable value exists. */
  total: DataTotal | null;
  ordering: DataOrdering;
  /** Sort actually applied, including any tie-breaker columns. */
  sort: DataSort[];
  /** Text columns the search ran against; empty when no search was sent. */
  searchColumns: string[];
}
