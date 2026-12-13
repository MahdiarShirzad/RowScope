import {
  API_ROUTES,
  connectionPath,
  type ConnectionStatusResponse,
  type ConnectionSummary,
  type ConnectionTestResult,
  type HealthResponse,
} from "@rowscope/shared-types";
import {
  connectionListSchema,
  connectionStatusResponseSchema,
  connectionSummarySchema,
  connectionTestResultSchema,
  healthResponseSchema,
  type ConnectionTestInput,
  type ConnectionWriteInput,
} from "@rowscope/validators";
import type { z } from "zod";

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
    readonly code?: string,
    readonly position?: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function errorMessageFrom(payload: unknown, status: number): string {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const { message } = payload;

    if (typeof message === "string" && message.trim().length > 0) {
      return message;
    }

    if (Array.isArray(message)) {
      const messages = message.filter((entry): entry is string => typeof entry === "string");

      if (messages.length > 0) {
        return messages.join("\n");
      }
    }
  }

  return `Request failed with status ${status}.`;
}

async function toApiError(response: Response): Promise<ApiRequestError> {
  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const record =
    typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : null;
  const code = typeof record?.code === "string" ? record.code : undefined;
  const position =
    typeof record?.position === "number" && Number.isInteger(record.position)
      ? record.position
      : undefined;

  return new ApiRequestError(
    errorMessageFrom(payload, response.status),
    response.status,
    code,
    position,
  );
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return schema.parse(await response.json());
}

async function requestVoid(path: string, init?: RequestInit): Promise<void> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { Accept: "application/json", ...init?.headers },
  });

  if (!response.ok) {
    throw await toApiError(response);
  }
}

/** Shared typed GET used by the explorer client. */
export async function getJson<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  return request(path, schema, { signal });
}

/** Shared typed request for JSON bodies, including record mutations. */
export async function sendJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit,
): Promise<T> {
  return request(path, schema, init);
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request(API_ROUTES.health, healthResponseSchema, { signal });
}

export async function fetchConnections(signal?: AbortSignal): Promise<ConnectionSummary[]> {
  return request(API_ROUTES.connections, connectionListSchema, { signal });
}

export async function testConnection(input: ConnectionTestInput): Promise<ConnectionTestResult> {
  return request(API_ROUTES.connectionTest, connectionTestResultSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function createConnection(input: ConnectionWriteInput): Promise<ConnectionSummary> {
  return request(API_ROUTES.connections, connectionSummarySchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateConnection(
  id: string,
  input: ConnectionWriteInput,
): Promise<ConnectionSummary> {
  return request(connectionPath(id), connectionSummarySchema, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteConnection(id: string): Promise<void> {
  await requestVoid(connectionPath(id), { method: "DELETE" });
}

export async function connectConnection(id: string): Promise<ConnectionStatusResponse> {
  return request(connectionPath(id, "connect"), connectionStatusResponseSchema, { method: "POST" });
}

export async function disconnectConnection(id: string): Promise<ConnectionStatusResponse> {
  return request(connectionPath(id, "disconnect"), connectionStatusResponseSchema, {
    method: "POST",
  });
}

export async function fetchConnectionStatus(id: string): Promise<ConnectionStatusResponse> {
  return request(connectionPath(id, "status"), connectionStatusResponseSchema);
}
