export const CONNECTION_SSL_MODES = ["disable", "require", "verify-full"] as const;

export type ConnectionSslMode = (typeof CONNECTION_SSL_MODES)[number];

export const CONNECTION_STATUSES = [
  "disconnected",
  "connecting",
  "connected",
  "disconnecting",
  "error",
] as const;

export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/**
 * Non-sensitive representation of a saved connection. Passwords, credential
 * identifiers, and raw connection URIs must never be included.
 */
export interface ConnectionSummary {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: ConnectionSslMode;
  /** Whether a password is stored in the OS credential store. */
  hasPassword: boolean;
  status: ConnectionStatus;
  /** Last sanitized connection error, when the status is `error`. */
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionTestResult {
  success: boolean;
  message: string;
  latencyMs: number;
  serverVersion?: string;
}

export interface ConnectionStatusResponse {
  id: string;
  status: ConnectionStatus;
  lastError?: string;
}
