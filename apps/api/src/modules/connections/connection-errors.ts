/**
 * PostgreSQL and Node network errors are translated into stable, human-readable
 * messages. Raw driver messages can include hosts and users, so the fallback is
 * deliberately generic: no credentials or connection strings are ever echoed.
 */

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ECONNREFUSED:
    "Connection refused. Confirm PostgreSQL is running and accepting TCP connections on this host and port.",
  ENOTFOUND: "Host not found. Check the hostname, DNS, and network access.",
  EAI_AGAIN: "Host not found. Check the hostname, DNS, and network access.",
  ETIMEDOUT: "Connection timed out. Check the host, port, firewall, and SSL settings.",
  ESOCKETTIMEDOUT: "Connection timed out. Check the host, port, firewall, and SSL settings.",
  ECONNRESET:
    "The connection was reset by the server. Check the server, network, and SSL settings.",
  EPIPE: "The server closed the connection unexpectedly. Check the server and SSL settings.",
  "28P01": "Authentication failed. Check the username and password.",
  "28000": "Authentication failed. The server rejected this user or host.",
  "42501": "The user does not have permission to access this database.",
  "3D000": "Database not found. Check the database name.",
  "57P03": "The server is starting up or not accepting connections. Try again shortly.",
  "53300": "The server has too many connections. Try again later.",
};

const TLS_ERROR_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_SSL_WRONG_VERSION_NUMBER",
]);

const GENERIC_FAILURE_MESSAGE =
  "Could not connect to PostgreSQL. Verify the host, port, database, and network access.";

const SSL_VERIFICATION_FAILURE_MESSAGE =
  'SSL certificate verification failed. Use SSL mode "require" for self-signed certificates, ' +
  "or trust the server certificate in your operating system CA store for verify-full.";

export class ConnectionAttemptError extends Error {
  constructor(readonly safeMessage: string) {
    super(safeMessage);
    this.name = "ConnectionAttemptError";
  }
}

function readCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;

    return typeof code === "string" ? code : undefined;
  }

  return undefined;
}

function readMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    const { message } = error;

    return typeof message === "string" ? message : "";
  }

  return "";
}

/**
 * Map any driver/network failure to a client-safe description. Never includes
 * the supplied password, URI, or SQL.
 */
export function describeConnectionFailure(error: unknown): string {
  const code = readCode(error);

  if (code && TLS_ERROR_CODES.has(code)) {
    return SSL_VERIFICATION_FAILURE_MESSAGE;
  }

  if (code && ERROR_MESSAGES[code]) {
    return ERROR_MESSAGES[code];
  }

  if (code?.startsWith("08")) {
    return "The server closed the connection during startup. Check server logs and SSL settings.";
  }

  if (code?.startsWith("28")) {
    return ERROR_MESSAGES["28000"] ?? GENERIC_FAILURE_MESSAGE;
  }

  const message = readMessage(error).toLowerCase();

  if (message.includes("does not support ssl")) {
    return 'The server does not support SSL connections. Set SSL mode to "disable" or enable SSL on the server.';
  }

  if (message.includes("timeout")) {
    return ERROR_MESSAGES["ETIMEDOUT"] ?? GENERIC_FAILURE_MESSAGE;
  }

  if (
    message.includes("self-signed certificate") ||
    message.includes("self signed certificate") ||
    message.includes("certificate")
  ) {
    return SSL_VERIFICATION_FAILURE_MESSAGE;
  }

  return GENERIC_FAILURE_MESSAGE;
}
