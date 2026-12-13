import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  RequestTimeoutException,
  ServiceUnavailableException,
} from "@nestjs/common";

import { readPostgresErrorCode } from "../explorer/explorer-errors.js";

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
