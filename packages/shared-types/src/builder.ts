import type { SqlExecutionResponse } from "./query.js";

/**
 * Visual Query Builder contracts.
 *
 * A visual query is a structured SELECT definition. It never contains SQL.
 * The backend validates every table and column reference against PostgreSQL
 * catalogs before the shared generator turns it into parameterized SQL.
 */

export const VISUAL_JOIN_TYPES = ["inner", "left", "right", "full", "cross"] as const;
export type VisualJoinType = (typeof VISUAL_JOIN_TYPES)[number];

export const VISUAL_JOIN_OPERATORS = ["eq", "neq", "lt", "lte", "gt", "gte"] as const;
export type VisualJoinOperator = (typeof VISUAL_JOIN_OPERATORS)[number];

export const VISUAL_FILTER_OPERATORS = [
  "eq",
  "neq",
  "lt",
  "lte",
  "gt",
  "gte",
  "like",
  "ilike",
  "in",
  "not_in",
  "is_null",
  "is_not_null",
  "between",
] as const;
export type VisualFilterOperator = (typeof VISUAL_FILTER_OPERATORS)[number];

export const VISUAL_AGGREGATE_FUNCTIONS = ["count", "sum", "avg", "min", "max"] as const;
export type VisualAggregateFunction = (typeof VISUAL_AGGREGATE_FUNCTIONS)[number];

export const VISUAL_SORT_DIRECTIONS = ["asc", "desc"] as const;
export type VisualSortDirection = (typeof VISUAL_SORT_DIRECTIONS)[number];

export const VISUAL_NULLS_ORDERS = ["default", "first", "last"] as const;
export type VisualNullsOrder = (typeof VISUAL_NULLS_ORDERS)[number];

export const VISUAL_COMBINATORS = ["and", "or"] as const;
export type VisualCombinator = (typeof VISUAL_COMBINATORS)[number];

/** A scalar bound to a generated `$n` parameter. */
export type VisualScalar = string | number | boolean;

export interface VisualCanvasPosition {
  x: number;
  y: number;
}

/** One table on the canvas. Referenced by an opaque id, never by its name. */
export interface VisualSource {
  id: string;
  schema: string;
  relation: string;
  /** Optional SQL alias. Null uses the relation name. */
  alias: string | null;
  position: VisualCanvasPosition;
}

export interface VisualColumnRef {
  sourceId: string;
  column: string;
}

export interface VisualAggregate {
  function: VisualAggregateFunction;
  /** Null together with `column` for COUNT(*). */
  sourceId: string | null;
  column: string | null;
}

export type VisualSelectItem =
  | {
      kind: "column";
      id: string;
      column: VisualColumnRef;
      alias: string | null;
    }
  | {
      kind: "aggregate";
      id: string;
      aggregate: VisualAggregate;
      alias: string | null;
    };

export interface VisualJoinCondition {
  id: string;
  /** Column on the already joined (left) source. */
  left: VisualColumnRef;
  /** Column on the newly joined (right) source. */
  right: VisualColumnRef;
  operator: VisualJoinOperator;
}

/**
 * Joins form a tree applied in order. The left source must already be in the
 * query; the right source is added by this join.
 */
export interface VisualJoin {
  id: string;
  type: VisualJoinType;
  leftSourceId: string;
  rightSourceId: string;
  conditions: VisualJoinCondition[];
}

/**
 * One filter condition. Operators decide which value fields are used:
 * - `is_null`, `is_not_null`: no value
 * - `in`, `not_in`: `values`
 * - `between`: `value` and `upperValue`
 * - everything else: `value`
 */
export interface VisualFilterCondition {
  kind: "condition";
  id: string;
  column: VisualColumnRef;
  operator: VisualFilterOperator;
  value: VisualScalar | null;
  values: VisualScalar[];
  upperValue: VisualScalar | null;
}

export interface VisualFilterGroup {
  kind: "group";
  id: string;
  combinator: VisualCombinator;
  children: VisualFilterNode[];
}

export type VisualFilterNode = VisualFilterCondition | VisualFilterGroup;

export interface VisualHavingCondition {
  id: string;
  aggregate: VisualAggregate;
  operator: VisualFilterOperator;
  value: VisualScalar | null;
  values: VisualScalar[];
  upperValue: VisualScalar | null;
}

export interface VisualSortItem {
  id: string;
  kind: "column" | "aggregate";
  column: VisualColumnRef | null;
  aggregate: VisualAggregate | null;
  direction: VisualSortDirection;
  nulls: VisualNullsOrder;
}

/** The complete, versioned visual SELECT definition. */
export interface VisualQueryDefinition {
  version: 1;
  sources: VisualSource[];
  select: VisualSelectItem[];
  joins: VisualJoin[];
  where: VisualFilterGroup;
  groupBy: VisualColumnRef[];
  having: VisualHavingCondition[];
  orderBy: VisualSortItem[];
  limit: number | null;
  offset: number | null;
}

export interface VisualQueryExecuteRequest {
  /** Client-generated id used to cancel this exact execution. */
  executionId: string;
  query: VisualQueryDefinition;
}

export interface GeneratedVisualSql {
  sql: string;
  parameters: VisualScalar[];
}

export type VisualQueryPreviewResponse = GeneratedVisualSql;

export interface VisualQueryExecuteResponse extends GeneratedVisualSql {
  execution: SqlExecutionResponse;
}

/** A saved visual query. It stores context, never credentials. */
export interface SavedVisualQuery {
  id: string;
  connectionId: string;
  database: string;
  name: string;
  definition: VisualQueryDefinition;
  createdAt: string;
  updatedAt: string;
}

export interface SavedVisualQueryCreateInput {
  name: string;
  database: string;
  definition: VisualQueryDefinition;
}

export interface SavedVisualQueryUpdateInput {
  name: string;
  definition: VisualQueryDefinition;
}

export interface SavedVisualQueryDeleteResponse {
  deleted: true;
}
