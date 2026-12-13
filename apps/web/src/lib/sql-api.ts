import {
  databaseQueriesPath,
  queryCancelPath,
  queryHistoryPath,
  type SqlCancelResponse,
  type SqlClearHistoryResponse,
  type SqlExecuteRequest,
  type SqlExecutionResponse,
  type SqlHistoryEntry,
} from "@rowscope/shared-types";
import {
  sqlCancelResponseSchema,
  sqlClearHistoryResponseSchema,
  sqlExecutionResponseSchema,
  sqlHistoryListSchema,
} from "@rowscope/validators";

import { getJson, sendJson } from "./api";

export function executeSql(
  connectionId: string,
  database: string,
  request: SqlExecuteRequest,
): Promise<SqlExecutionResponse> {
  return sendJson(databaseQueriesPath(connectionId, database), sqlExecutionResponseSchema, {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export function cancelSql(
  connectionId: string,
  database: string,
  executionId: string,
): Promise<SqlCancelResponse> {
  return sendJson(queryCancelPath(connectionId, database, executionId), sqlCancelResponseSchema, {
    method: "POST",
    body: "{}",
  });
}

export interface HistoryRequest {
  database?: string;
  search?: string;
  limit?: number;
}

export function historySearchParams(request: HistoryRequest): string {
  const params = new URLSearchParams();

  if (request.database) {
    params.set("database", request.database);
  }

  if (request.search) {
    params.set("search", request.search);
  }

  if (request.limit) {
    params.set("limit", String(request.limit));
  }

  return params.toString();
}

export function fetchQueryHistory(
  connectionId: string,
  request: HistoryRequest,
  signal?: AbortSignal,
): Promise<SqlHistoryEntry[]> {
  const search = historySearchParams(request);

  return getJson(
    `${queryHistoryPath(connectionId)}${search ? `?${search}` : ""}`,
    sqlHistoryListSchema,
    signal,
  );
}

export function clearQueryHistory(
  connectionId: string,
  database?: string,
): Promise<SqlClearHistoryResponse> {
  const search = historySearchParams({ database });

  return sendJson(
    `${queryHistoryPath(connectionId)}${search ? `?${search}` : ""}`,
    sqlClearHistoryResponseSchema,
    { method: "DELETE" },
  );
}
