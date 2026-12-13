import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  RequestTimeoutException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { sqlExceptionMessage, toSqlException } from "./sql-errors.js";

function pgError(fields: Record<string, unknown>): Error {
  return Object.assign(new Error("raw driver text with SELECT secret"), fields);
}

describe("toSqlException", () => {
  it("maps syntax errors with a safe message and position", () => {
    const error = toSqlException(pgError({ code: "42601", position: "12" }));

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.message).toMatch(/syntax error/);
    expect(error.message).not.toContain("raw driver");
    expect((error as BadRequestException).getResponse()).toMatchObject({
      code: "42601",
      position: 12,
    });
    expect(sqlExceptionMessage(error)).toMatch(/syntax error/);
  });

  it("maps missing objects, constraints, and permissions", () => {
    expect(toSqlException(pgError({ code: "42P01" })).message).toMatch(/table or view/);
    expect(toSqlException(pgError({ code: "42703" })).message).toMatch(/column/);
    expect(
      toSqlException(pgError({ code: "23505", constraint: "users_email_key" })).message,
    ).toContain("users_email_key");
    expect(toSqlException(pgError({ code: "42501" }))).toBeInstanceOf(ForbiddenException);
  });

  it("maps timeouts, cancellations, and connection loss", () => {
    expect(toSqlException(pgError({ code: "57014" }))).toBeInstanceOf(RequestTimeoutException);
    expect(toSqlException(pgError({ code: "57P01" }))).toBeInstanceOf(ServiceUnavailableException);
    expect(toSqlException(pgError({ code: "ECONNRESET" }))).toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("maps unknown database errors to a generic SQL error", () => {
    const error = toSqlException(pgError({ code: "XX000" }));

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.message).toBe("PostgreSQL rejected the statement.");
    expect(error.message).not.toContain("raw driver");
  });

  it("maps non-database errors to a bad gateway", () => {
    expect(toSqlException(new Error("socket exploded"))).toBeInstanceOf(BadGatewayException);
  });
});
