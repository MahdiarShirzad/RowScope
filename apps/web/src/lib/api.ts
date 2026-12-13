import { API_ROUTES, type HealthResponse } from "@rowscope/shared-types";
import { healthResponseSchema } from "@rowscope/validators";

const DEFAULT_API_URL = "http://127.0.0.1:4000";

/**
 * The browser talks to the RowScope API only. It never connects to PostgreSQL
 * directly; all database access stays behind the backend connection layer.
 */
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL).replace(/\/$/, "");

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new ApiRequestError(`Request failed with status ${response.status}`, response.status);
  }

  return response.json();
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const payload = await getJson(API_ROUTES.health, signal);

  return healthResponseSchema.parse(payload);
}
