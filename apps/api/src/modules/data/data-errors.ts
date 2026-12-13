import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  RequestTimeoutException,
  ServiceUnavailableException,
} from "@nestjs/common";

import { readPostgresErrorCode } from "../explorer/explorer-errors.js";

interface PostgresMutationError {
  constraint?: string;
  column?: string;
}

function readMutationDetails(error: unknown): PostgresMutationError {
  if (typeof error !== "object" || error === null) {
    return {};
  }

  const record = error as Record<string, unknown>;

  return {
    constraint: typeof record.constraint === "string" ? record.constraint : undefined,
    column: typeof record.column === "string" ? record.column : undefined,
  };
}

function constraintSuffix(constraint: string | undefined): string {
  return constraint ? ` (constraint "${constraint}")` : "";
}

/**
 * Translate row-browsing failures into fixed messages. Raw driver errors can
 * contain SQL, identifiers, hosts, and values, so they never reach the browser.
 */
export function toDataException(error: unknown): Error {
  const code = readPostgresErrorCode(error);

  if (code === "42501") {
    return new ForbiddenException(
      "The connected user does not have permission to read rows from this relation.",
    );
  }

  if (code === "42P01") {
    return new NotFoundException("The requested relation no longer exists.");
  }

  if (code === "3D000") {
    return new NotFoundException("The requested database does not exist or is not accessible.");
  }

  if (code === "57014") {
    return new RequestTimeoutException(
      "The data query took too long. Reduce the page size, choose fewer columns, or add a filter.",
    );
  }

  if (
    code === "22P02" ||
    code === "22003" ||
    code === "22007" ||
    code === "22008" ||
    code === "22023" ||
    code === "42883"
  ) {
    return new BadRequestException(
      "A filter or search value is not valid for the selected column type.",
    );
  }

  if (code === "28P01" || code === "28000") {
    return new BadGatewayException(
      "PostgreSQL rejected the connection while reading rows. Reconnect and try again.",
    );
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
    return new ServiceUnavailableException(
      "The PostgreSQL connection is no longer available. Reconnect and try again.",
    );
  }

  return new BadGatewayException(
    "Could not read PostgreSQL records. Verify the connection and user permissions.",
  );
}

/**
 * Translate mutation failures without exposing driver text, SQL, or values.
 * Constraint and column names come from structured error fields only.
 */
export function toMutationException(error: unknown): Error {
  const code = readPostgresErrorCode(error);
  const { constraint, column } = readMutationDetails(error);

  if (code === "23505") {
    return new BadRequestException(
      `A record with the same unique value already exists${constraintSuffix(constraint)}.`,
    );
  }

  if (code === "23503") {
    return new BadRequestException(
      `This record breaks a foreign-key relationship${constraintSuffix(constraint)}. ` +
        "A referenced record is missing, or another record still references this one.",
    );
  }

  if (code === "23502") {
    return new BadRequestException(
      column ? `Column "${column}" cannot be NULL.` : "A required column cannot be NULL.",
    );
  }

  if (code === "23514") {
    return new BadRequestException(
      `The record violates a check constraint${constraintSuffix(constraint)}.`,
    );
  }

  if (code === "22P02") {
    return new BadRequestException("A value is not valid for the selected column type.");
  }

  if (code === "22003" || code === "22001") {
    return new BadRequestException(
      "A value is out of range or too long for the selected column type.",
    );
  }

  if (code === "42501") {
    return new ForbiddenException(
      "The connected user does not have permission to modify this relation.",
    );
  }

  if (code === "40001" || code === "40P01" || code === "23P01") {
    return new ConflictException(
      "The record changed while saving. Refresh the records and try again.",
    );
  }

  if (code === "57014") {
    return new RequestTimeoutException("The change took too long and was rolled back. Try again.");
  }

  if (code === "42P01" || code === "3D000") {
    return new NotFoundException("The relation or database no longer exists.");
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
    return new ServiceUnavailableException(
      "The PostgreSQL connection is no longer available. Reconnect and try again.",
    );
  }

  return new BadGatewayException(
    "Could not save the change in PostgreSQL. Verify the connection and user permissions.",
  );
}
