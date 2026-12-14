/**
 * API paths are centralized so the frontend never hard-codes route strings.
 * Paths are absolute against the API origin and include the global prefix.
 */
export const API_ROUTES = {
  health: "/api/health",
  connections: "/api/connections",
  connectionTest: "/api/connections/test",
} as const;

export type ApiRoute = (typeof API_ROUTES)[keyof typeof API_ROUTES];

export type ConnectionAction = "connect" | "disconnect" | "status";

export function connectionPath(id: string, action?: ConnectionAction): string {
  const path = `${API_ROUTES.connections}/${encodeURIComponent(id)}`;

  return action ? `${path}/${action}` : path;
}

/** Path helpers for the Database Explorer. Every segment is encoded exactly once. */
export function connectionDatabasesPath(connectionId: string): string {
  return `${connectionPath(connectionId)}/databases`;
}

export function databaseSchemasPath(connectionId: string, database: string): string {
  return `${connectionDatabasesPath(connectionId)}/${encodeURIComponent(database)}/schemas`;
}

export function schemaRelationsPath(
  connectionId: string,
  database: string,
  schema: string,
): string {
  return `${databaseSchemasPath(connectionId, database)}/${encodeURIComponent(schema)}/relations`;
}

export function relationStructurePath(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
): string {
  return `${schemaRelationsPath(connectionId, database, schema)}/${encodeURIComponent(relation)}/structure`;
}

/** Read-only record browsing for one relation. */
export function relationRowsPath(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
): string {
  return `${schemaRelationsPath(connectionId, database, schema)}/${encodeURIComponent(relation)}/rows`;
}

/** SQL Workspace execution and history endpoints. */
export function databaseQueriesPath(connectionId: string, database: string): string {
  return `${connectionDatabasesPath(connectionId)}/${encodeURIComponent(database)}/queries`;
}

export function queryCancelPath(
  connectionId: string,
  database: string,
  executionId: string,
): string {
  return `${databaseQueriesPath(connectionId, database)}/${encodeURIComponent(executionId)}/cancel`;
}

export function queryHistoryPath(connectionId: string): string {
  return `${connectionPath(connectionId)}/query-history`;
}

/** Visual Query Builder endpoints. */
export function visualQueriesPath(connectionId: string): string {
  return `${connectionPath(connectionId)}/visual-queries`;
}

export function visualQueryPath(connectionId: string, queryId: string): string {
  return `${visualQueriesPath(connectionId)}/${encodeURIComponent(queryId)}`;
}

export function visualQueryDuplicatePath(connectionId: string, queryId: string): string {
  return `${visualQueryPath(connectionId, queryId)}/duplicate`;
}

export function databaseVisualQueriesPath(connectionId: string, database: string): string {
  return `${connectionDatabasesPath(connectionId)}/${encodeURIComponent(database)}/visual-queries`;
}

export function visualQueryPreviewPath(connectionId: string, database: string): string {
  return `${databaseVisualQueriesPath(connectionId, database)}/preview`;
}

export function visualQueryExecutePath(connectionId: string, database: string): string {
  return `${databaseVisualQueriesPath(connectionId, database)}/execute`;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  /** ISO-8601 timestamp of when the response was produced. */
  timestamp: string;
  /** Process uptime in seconds. */
  uptimeSeconds: number;
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string | string[];
  error: string;
  /** Machine-readable PostgreSQL SQLSTATE when a database error caused this response. */
  code?: string;
  /** One-based character position in the submitted SQL, when PostgreSQL reports one. */
  position?: number;
  path?: string;
  timestamp?: string;
}
