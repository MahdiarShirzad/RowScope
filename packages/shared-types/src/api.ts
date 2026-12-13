/**
 * API paths are centralized so the frontend never hard-codes route strings.
 * Paths are absolute against the API origin and include the global prefix.
 */
export const API_ROUTES = {
  health: "/api/health",
} as const;

export type ApiRoute = (typeof API_ROUTES)[keyof typeof API_ROUTES];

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
  path?: string;
  timestamp?: string;
}
