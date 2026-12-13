import {
  BadGatewayException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

/**
 * Translate PostgreSQL catalog failures into fixed, sanitized API errors. Raw
 * driver messages can contain SQL, object names, hosts, and users, so they are
 * logged by the caller and never returned to the browser.
 */
export function toMetadataException(error: unknown): Error {
  const code = readCode(error);

  if (code === "42501") {
    return new ForbiddenException(
      "The connected user does not have permission to read this database metadata.",
    );
  }

  if (code === "3D000") {
    return new NotFoundException("The requested database does not exist or is not accessible.");
  }

  if (code === "42P01") {
    return new NotFoundException("The requested relation no longer exists.");
  }

  if (code === "28P01" || code === "28000") {
    return new BadGatewayException(
      "PostgreSQL rejected the connection while reading metadata. Reconnect and try again.",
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
    "Could not read PostgreSQL metadata. Verify the connection and user permissions.",
  );
}

export function readPostgresErrorCode(error: unknown): string | undefined {
  return readCode(error);
}

function readCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;

    return typeof code === "string" ? code : undefined;
  }

  return undefined;
}
