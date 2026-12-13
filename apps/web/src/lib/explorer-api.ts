import {
  connectionDatabasesPath,
  databaseSchemasPath,
  relationStructurePath,
  schemaRelationsPath,
  type DatabaseInfo,
  type RelationStructure,
  type RelationSummary,
  type SchemaInfo,
} from "@rowscope/shared-types";
import {
  databaseListSchema,
  relationListSchema,
  relationStructureSchema,
  schemaListSchema,
} from "@rowscope/validators";

import { getJson } from "./api";

/**
 * The explorer reads metadata from the RowScope API only. Every response is
 * validated with the shared schemas so the browser cannot render a shape the
 * backend did not promise.
 */
export function fetchDatabases(
  connectionId: string,
  options: { includeTemplates: boolean },
  signal?: AbortSignal,
): Promise<DatabaseInfo[]> {
  const query = options.includeTemplates ? "?includeTemplates=true" : "";

  return getJson(
    `${connectionDatabasesPath(connectionId)}${query}`,
    databaseListSchema,
    signal,
  );
}

export function fetchSchemas(
  connectionId: string,
  database: string,
  options: { includeSystem: boolean },
  signal?: AbortSignal,
): Promise<SchemaInfo[]> {
  const query = options.includeSystem ? "?includeSystem=true" : "";

  return getJson(
    `${databaseSchemasPath(connectionId, database)}${query}`,
    schemaListSchema,
    signal,
  );
}

export function fetchRelations(
  connectionId: string,
  database: string,
  schema: string,
  signal?: AbortSignal,
): Promise<RelationSummary[]> {
  return getJson(
    schemaRelationsPath(connectionId, database, schema),
    relationListSchema,
    signal,
  );
}

export function fetchRelationStructure(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  signal?: AbortSignal,
): Promise<RelationStructure> {
  return getJson(
    relationStructurePath(connectionId, database, schema, relation),
    relationStructureSchema,
    signal,
  );
}
