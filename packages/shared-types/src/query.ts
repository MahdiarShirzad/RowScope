import type { DataCellValue } from "./data.js";

/** Stored query-history outcomes. */
export const SQL_HISTORY_STATUSES = ["success", "error", "cancelled"] as const;
export type SqlHistoryStatus = (typeof SQL_HISTORY_STATUSES)[number];

export const SQL_EXECUTION_STATUSES = ["success", "cancelled"] as const;
export type SqlExecutionStatus = (typeof SQL_EXECUTION_STATUSES)[number];

export interface SqlResultColumn {
  name: string;
  /** PostgreSQL type name when the OID is a known built-in type. */
  dataType: string | null;
  /** PostgreSQL type OID reported by the driver. */
  dataTypeId: number;
}

export interface SqlResultSet {
  /** Command tag such as SELECT, INSERT, UPDATE, or CREATE TABLE. */
  command: string;
  columns: SqlResultColumn[];
  /** Rows are arrays so duplicate column names stay unambiguous. */
  rows: DataCellValue[][];
  /** Number of rows included in this response. */
  returnedRows: number;
  /** Rows affected for INSERT/UPDATE/DELETE, or null. */
  affectedRows: number | null;
  /** True when this result set was cut at the row limit. */
  truncated: boolean;
}

export interface SqlExecutionResponse {
  executionId: string;
  database: string;
  status: SqlExecutionStatus;
  results: SqlResultSet[];
  /** Total rows included across every result set. */
  returnedRows: number;
  /** True when any result set was cut at the row limit. */
  truncated: boolean;
  durationMs: number;
  /** True when the script left a transaction open and RowScope rolled it back. */
  transactionRolledBack: boolean;
}

/** A value bound to a `$n` placeholder. Values never enter the SQL text. */
export type SqlParameter = string | number | boolean;

export interface SqlExecuteRequest {
  /** Client-generated id used to cancel this exact execution. */
  executionId: string;
  sql: string;
  /** Optional bound values for parameterized SQL such as visual queries. */
  parameters?: SqlParameter[];
}

export interface SqlCancelResponse {
  cancelled: boolean;
}

export interface SqlHistoryEntry {
  id: string;
  connectionId: string;
  connectionName: string;
  database: string;
  sql: string;
  status: SqlHistoryStatus;
  durationMs: number;
  rowCount: number;
  /** Safe error text; never a raw driver message or connection string. */
  errorMessage: string | null;
  createdAt: string;
}

export interface SqlClearHistoryResponse {
  deleted: number;
}
