import {
  relationRowsPath,
  type DataDeleteRequest,
  type DataDeleteResponse,
  type DataInsertRequest,
  type DataMutationResponse,
  type DataMutationValues,
  type DataUpdateRequest,
} from "@rowscope/shared-types";
import { dataDeleteResponseSchema, dataMutationResponseSchema } from "@rowscope/validators";

import { sendJson } from "./api";

function rowsPath(connectionId: string, database: string, schema: string, relation: string) {
  return relationRowsPath(connectionId, database, schema, relation);
}

export function insertRecord(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  values: DataMutationValues,
): Promise<DataMutationResponse> {
  const body: DataInsertRequest = { values };

  return sendJson(rowsPath(connectionId, database, schema, relation), dataMutationResponseSchema, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateRecord(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  request: DataUpdateRequest,
): Promise<DataMutationResponse> {
  return sendJson(rowsPath(connectionId, database, schema, relation), dataMutationResponseSchema, {
    method: "PATCH",
    body: JSON.stringify(request),
  });
}

export function deleteRecord(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  request: DataDeleteRequest,
): Promise<DataDeleteResponse> {
  return sendJson(rowsPath(connectionId, database, schema, relation), dataDeleteResponseSchema, {
    method: "DELETE",
    body: JSON.stringify(request),
  });
}
