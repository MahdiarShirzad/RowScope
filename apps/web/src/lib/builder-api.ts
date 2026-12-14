import {
  visualQueriesPath,
  visualQueryDuplicatePath,
  visualQueryExecutePath,
  visualQueryPath,
  type SavedVisualQuery,
  type SavedVisualQueryCreateInput,
  type SavedVisualQueryDeleteResponse,
  type SavedVisualQueryUpdateInput,
  type VisualQueryExecuteRequest,
  type VisualQueryExecuteResponse,
} from "@rowscope/shared-types";
import {
  savedVisualQueryDeleteResponseSchema,
  savedVisualQueryListSchema,
  savedVisualQuerySchema,
  visualQueryExecuteResponseSchema,
} from "@rowscope/validators";

import { getJson, sendJson } from "./api";

export function fetchSavedVisualQueries(
  connectionId: string,
  database?: string,
  signal?: AbortSignal,
): Promise<SavedVisualQuery[]> {
  const search = database ? `?database=${encodeURIComponent(database)}` : "";

  return getJson(`${visualQueriesPath(connectionId)}${search}`, savedVisualQueryListSchema, signal);
}

export function createSavedVisualQuery(
  connectionId: string,
  input: SavedVisualQueryCreateInput,
): Promise<SavedVisualQuery> {
  return sendJson(visualQueriesPath(connectionId), savedVisualQuerySchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateSavedVisualQuery(
  connectionId: string,
  queryId: string,
  input: SavedVisualQueryUpdateInput,
): Promise<SavedVisualQuery> {
  return sendJson(visualQueryPath(connectionId, queryId), savedVisualQuerySchema, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function duplicateSavedVisualQuery(
  connectionId: string,
  queryId: string,
): Promise<SavedVisualQuery> {
  return sendJson(visualQueryDuplicatePath(connectionId, queryId), savedVisualQuerySchema, {
    method: "POST",
    body: "{}",
  });
}

export function deleteSavedVisualQuery(
  connectionId: string,
  queryId: string,
): Promise<SavedVisualQueryDeleteResponse> {
  return sendJson(visualQueryPath(connectionId, queryId), savedVisualQueryDeleteResponseSchema, {
    method: "DELETE",
  });
}

export function executeVisualQuery(
  connectionId: string,
  database: string,
  request: VisualQueryExecuteRequest,
): Promise<VisualQueryExecuteResponse> {
  return sendJson(
    visualQueryExecutePath(connectionId, database),
    visualQueryExecuteResponseSchema,
    {
      method: "POST",
      body: JSON.stringify(request),
    },
  );
}
