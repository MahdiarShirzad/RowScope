import {
  relationRowsPath,
  type DataCountMode,
  type DataFilter,
  type DataFilterMode,
  type DataRowsResponse,
  type DataSort,
} from "@rowscope/shared-types";
import { dataRowsResponseSchema } from "@rowscope/validators";

import { getJson } from "./api";

export interface RowsRequest {
  offset: number;
  limit: number;
  columns?: string[];
  sort?: DataSort[];
  filters?: DataFilter[];
  filterMatch?: DataFilterMode;
  search?: string;
  searchColumns?: string[];
  count?: DataCountMode;
}

/** Serialize a structured request without ever building SQL in the browser. */
export function rowsSearchParams(request: RowsRequest): string {
  const params = new URLSearchParams();

  params.set("offset", String(request.offset));
  params.set("limit", String(request.limit));

  if (request.count) {
    params.set("count", request.count);
  }

  if (request.filterMatch) {
    params.set("filterMatch", request.filterMatch);
  }

  if (request.columns && request.columns.length > 0) {
    params.set("columns", JSON.stringify(request.columns));
  }

  if (request.sort && request.sort.length > 0) {
    params.set("sort", JSON.stringify(request.sort));
  }

  if (request.filters && request.filters.length > 0) {
    params.set("filters", JSON.stringify(request.filters));
  }

  if (request.search) {
    params.set("search", request.search);
  }

  if (request.searchColumns && request.searchColumns.length > 0) {
    params.set("searchColumns", JSON.stringify(request.searchColumns));
  }

  return params.toString();
}

export function fetchRows(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  request: RowsRequest,
  signal?: AbortSignal,
): Promise<DataRowsResponse> {
  const path = relationRowsPath(connectionId, database, schema, relation);

  return getJson(`${path}?${rowsSearchParams(request)}`, dataRowsResponseSchema, signal);
}
