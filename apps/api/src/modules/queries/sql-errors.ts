import {
  BadGatewayException,
  HttpException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  RequestTimeoutException,
  ServiceUnavailableException,
} from "@nestjs/common";

import { readPostgresErrorCode } from "../explorer/explorer-errors.js";

interface PostgresDetails {
  constraint?: string;
  column?: string;
  position?: number;
}

function readDetails(error: unknown): PostgresDetails {
  if (typeof error !== "object" || error === null) {
    return {};
  }

  const record = error as Record<string, unknown>;
  const rawPosition = record.position;
  const position =
    typeof rawPosition === "string" && /^\d+$/.test(rawPosition)
      ? Number(rawPosition)
      : typeof rawPosition === "number" && Number.isInteger(rawPosition)
        ? rawPosition
        : undefined;

  return {
    constraint: typeof record.constraint === "string" ? record.constraint : undefined,
    column: typeof record.column === "string" ? record.column : undefined,
    position: position !== undefined && position > 0 ? position : undefined,
  };
}

function suffix(value: string | undefined, label: string): string {
  return value ? ` (${label} "${value}")` : "";
}

/** A SQL error with a safe message and optional position for the editor. */
export class SqlRequestError extends BadRequestException {
  constructor(
    message: string,
    readonly sqlState: string | undefined,
    readonly position: number | undefined,
  ) {
    super({
      message,
      error: "SQL Error",
      ...(sqlState ? { code: sqlState } : {}),
      ...(position ? { position } : {}),
    });
  }
}

/**
 * Map PostgreSQL failures without exposing driver text, SQL, or parameter
 * values. Column, constraint, and position fields are structured parts of the
 * error and are safe to show.
 */
export function toSqlException(error: unknown): Error {
  if (error instanceof HttpException) {
    return error;
  }

  const code = readPostgresErrorCode(error);
  const { constraint, column, position } = readDetails(error);

  if (code === "42601") {
    return new SqlRequestError(
      "PostgreSQL reported a syntax error. Check the statement near the reported position.",
      code,
      position,
    );
  }

  if (code === "42P01") {
    return new SqlRequestError(
      "A table or view referenced by the statement does not exist.",
      code,
      position,
    );
  }

  if (code === "42703") {
    return new SqlRequestError(
      "A column referenced by the statement does not exist.",
      code,
      position,
    );
  }

  if (code === "42883") {
    return new SqlRequestError(
      "A function referenced by the statement does not exist or has incompatible arguments.",
      code,
      position,
    );
  }

  if (code === "3F000") {
    return new SqlRequestError(
      "A schema referenced by the statement does not exist.",
      code,
      position,
    );
  }

  if (code === "42501") {
    return new ForbiddenException({
      message: "The connected user does not have permission to run this statement.",
      error: "Forbidden",
      code,
    });
  }

  if (code === "23505") {
    return new SqlRequestError(
      `The statement violates a unique constraint${suffix(constraint, "constraint")}.`,
      code,
      position,
    );
  }

  if (code === "23503") {
    return new SqlRequestError(
      `The statement violates a foreign-key constraint${suffix(constraint, "constraint")}.`,
      code,
      position,
    );
  }

  if (code === "23502") {
    return new SqlRequestError(
      column
        ? `Column "${column}" cannot be NULL.`
        : "A NOT NULL constraint rejected the statement.",
      code,
      position,
    );
  }

  if (code === "23514") {
    return new SqlRequestError(
      `The statement violates a check constraint${suffix(constraint, "constraint")}.`,
      code,
      position,
    );
  }

  if (code === "23P01") {
    return new SqlRequestError(
      `The statement violates an exclusion constraint${suffix(constraint, "constraint")}.`,
      code,
      position,
    );
  }

  if (code === "22012") {
    return new SqlRequestError("The statement attempted division by zero.", code, position);
  }

  if (code === "22P02" || code === "22007" || code === "22008") {
    return new SqlRequestError(
      "A value in the statement is not valid for its PostgreSQL type.",
      code,
      position,
    );
  }

  if (code === "22003" || code === "22001") {
    return new SqlRequestError(
      "A value in the statement is out of range or too long for its PostgreSQL type.",
      code,
      position,
    );
  }

  if (code === "42804" || code === "428C9" || code === "42P10") {
    return new SqlRequestError(
      "The statement has a type, generated-column, or query-structure conflict.",
      code,
      position,
    );
  }

  if (code === "0A000") {
    return new SqlRequestError(
      "PostgreSQL does not support this feature in the current context.",
      code,
      position,
    );
  }

  if (code === "25006") {
    return new SqlRequestError(
      "The statement tries to change data in a read-only transaction.",
      code,
      position,
    );
  }

  if (code === "25P02") {
    return new SqlRequestError(
      "The current transaction is aborted. Add ROLLBACK to the script and try again.",
      code,
      position,
    );
  }

  if (code === "40001" || code === "40P01") {
    return new ConflictException({
      message:
        "PostgreSQL detected a serialization failure or deadlock. The statement was not retried automatically.",
      error: "Conflict",
      code,
    });
  }

  if (code === "57014") {
    return new RequestTimeoutException({
      message: "The statement exceeded the SQL Workspace timeout and was cancelled.",
      error: "Request Timeout",
      code,
    });
  }

  if (code === "53300" || code === "53400") {
    return new ServiceUnavailableException({
      message: "PostgreSQL has no free connection slot for this statement. Try again shortly.",
      error: "Service Unavailable",
      code,
    });
  }

  if (code === "28P01" || code === "28000") {
    return new BadGatewayException({
      message: "PostgreSQL rejected the connection. Reconnect and try again.",
      error: "Bad Gateway",
      code,
    });
  }

  if (
    code?.startsWith("08") ||
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE"
  ) {
    return new ServiceUnavailableException({
      message: "The PostgreSQL connection was lost while the statement was running.",
      error: "Service Unavailable",
      ...(code ? { code } : {}),
    });
  }

  if (code) {
    return new SqlRequestError("PostgreSQL rejected the statement.", code, position);
  }

  return new BadGatewayException(
    "The SQL statement could not be executed. Check the connection and try again.",
  );
}

/** Message from a mapped exception, safe to store in query history. */
export function sqlExceptionMessage(error: Error): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();

    if (typeof response === "object" && response !== null && "message" in response) {
      const message = (response as { message?: unknown }).message;

      if (typeof message === "string") {
        return message;
      }
    }
  }

  return error.message;
}
