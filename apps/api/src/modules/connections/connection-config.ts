import type { ConnectionSslMode } from "@rowscope/shared-types";
import type { ConnectionTestInput, ConnectionWriteInput } from "@rowscope/validators";
import type { PoolConfig } from "pg";
import { parse as parsePostgresUri } from "pg-connection-string";

export type ConnectionInput = ConnectionWriteInput | ConnectionTestInput;

/**
 * Fully resolved configuration used to open PostgreSQL pools. It only lives in
 * memory: passwords are never persisted here and the raw URI is discarded.
 */
export interface ResolvedConnectionConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: ConnectionSslMode;
  password?: string;
}

/**
 * Raised for user-correctable configuration problems. Messages are safe to
 * return to the client and never contain the original URI or password.
 */
export class ConnectionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectionConfigError";
  }
}

const SUPPORTED_URI_PARAMETERS = new Set(["ssl", "sslmode"]);
const SUPPORTED_SSL_MODES = new Set<ConnectionSslMode>(["disable", "require", "verify-full"]);
const DEFAULT_PORT = 5432;

const POOL_LIMITS = {
  max: 5,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
} as const;

export function resolveConnectionInput(input: ConnectionInput): ResolvedConnectionConfig {
  if (input.method === "fields") {
    return {
      host: input.host,
      port: input.port,
      database: input.database,
      username: input.username,
      sslMode: input.sslMode,
      password: input.password,
    };
  }

  return resolveConnectionUri(input.uri);
}

export function resolveConnectionUri(uri: string): ResolvedConnectionConfig {
  let url: URL;

  try {
    url = new URL(uri);
  } catch {
    throw new ConnectionConfigError("The connection URI could not be parsed.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ConnectionConfigError("Use a postgres:// or postgresql:// connection URI.");
  }

  for (const parameter of url.searchParams.keys()) {
    if (!SUPPORTED_URI_PARAMETERS.has(parameter)) {
      throw new ConnectionConfigError(
        `The connection URI parameter "${parameter}" is not supported. ` +
          "Use only sslmode (disable, require, verify-full) or configure individual fields.",
      );
    }
  }

  const sslMode = resolveUriSslMode(url);

  // SSL behavior is derived above. Strip SSL parameters before handing the URI
  // to the parser so it neither emits deprecation warnings nor opens files.
  const parseTarget = new URL(url);
  parseTarget.searchParams.delete("sslmode");
  parseTarget.searchParams.delete("ssl");

  let parsed: ReturnType<typeof parsePostgresUri>;

  try {
    parsed = parsePostgresUri(parseTarget.toString());
  } catch {
    throw new ConnectionConfigError("The connection URI could not be parsed.");
  }

  const host = typeof parsed.host === "string" ? parsed.host.trim() : "";
  const username = typeof parsed.user === "string" ? parsed.user.trim() : "";
  const database = typeof parsed.database === "string" ? parsed.database.trim() : "";

  if (!host) {
    throw new ConnectionConfigError("The connection URI must include a host.");
  }

  if (/\s/.test(host)) {
    throw new ConnectionConfigError("The connection URI host must not contain whitespace.");
  }

  if (!username) {
    throw new ConnectionConfigError("The connection URI must include a username.");
  }

  if (!database) {
    throw new ConnectionConfigError("The connection URI must include a database name.");
  }

  const port = parsed.port === undefined || parsed.port === "" ? DEFAULT_PORT : Number(parsed.port);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new ConnectionConfigError("The connection URI port must be between 1 and 65535.");
  }

  const password =
    typeof parsed.password === "string" && parsed.password.length > 0 ? parsed.password : undefined;

  return { host, port, database, username, sslMode, password };
}

function resolveUriSslMode(url: URL): ConnectionSslMode {
  const sslmode = url.searchParams.get("sslmode");

  if (sslmode !== null) {
    const normalized = sslmode.trim().toLowerCase();

    if (!SUPPORTED_SSL_MODES.has(normalized as ConnectionSslMode)) {
      throw new ConnectionConfigError(
        `The SSL mode "${sslmode}" is not supported. Use disable, require, or verify-full.`,
      );
    }

    return normalized as ConnectionSslMode;
  }

  const ssl = url.searchParams.get("ssl");

  if (ssl !== null) {
    const normalized = ssl.trim().toLowerCase();

    if (normalized === "true" || normalized === "1") {
      return "verify-full";
    }

    if (normalized === "false" || normalized === "0") {
      return "disable";
    }

    throw new ConnectionConfigError(
      'The "ssl" URI parameter must be true or false. Prefer sslmode.',
    );
  }

  return "disable";
}

/**
 * TLS behavior for a saved SSL mode.
 * - `disable`: no TLS.
 * - `require`: encrypt but accept any certificate (self-signed / managed clouds).
 * - `verify-full`: verify the certificate chain and hostname.
 */
export function sslConfigForMode(mode: ConnectionSslMode): false | { rejectUnauthorized: boolean } {
  return mode === "disable" ? false : { rejectUnauthorized: mode === "verify-full" };
}

export function buildPoolConfig(config: ResolvedConnectionConfig): PoolConfig {
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl: sslConfigForMode(config.sslMode),
    application_name: "RowScope",
    keepAlive: true,
    ...POOL_LIMITS,
  };
}
