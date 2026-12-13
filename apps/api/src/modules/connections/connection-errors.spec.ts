import { describe, expect, it } from "vitest";

import { describeConnectionFailure } from "./connection-errors.js";

function errorWithCode(code: string, message = "driver failure"): Error {
  return Object.assign(new Error(message), { code });
}

describe("describeConnectionFailure", () => {
  it("maps network error codes to actionable messages", () => {
    expect(describeConnectionFailure(errorWithCode("ECONNREFUSED"))).toContain(
      "Connection refused",
    );
    expect(describeConnectionFailure(errorWithCode("ENOTFOUND"))).toContain("Host not found");
    expect(describeConnectionFailure(errorWithCode("ETIMEDOUT"))).toContain("timed out");
    expect(describeConnectionFailure(errorWithCode("ECONNRESET"))).toContain("reset");
  });

  it("maps PostgreSQL authentication and database errors", () => {
    expect(describeConnectionFailure(errorWithCode("28P01"))).toContain("Authentication failed");
    expect(describeConnectionFailure(errorWithCode("28000"))).toContain("Authentication failed");
    expect(describeConnectionFailure(errorWithCode("3D000"))).toContain("Database not found");
    expect(describeConnectionFailure(errorWithCode("42501"))).toContain("permission");
    expect(describeConnectionFailure(errorWithCode("57P03"))).toContain("starting up");
  });

  it("maps TLS certificate failures", () => {
    expect(describeConnectionFailure(errorWithCode("DEPTH_ZERO_SELF_SIGNED_CERT"))).toContain(
      "SSL certificate verification failed",
    );
    expect(describeConnectionFailure(errorWithCode("ERR_TLS_CERT_ALTNAME_INVALID"))).toContain(
      "SSL",
    );
  });

  it("detects timeout messages without an error code", () => {
    expect(describeConnectionFailure(new Error("timeout expired"))).toContain("timed out");
  });

  it("explains when the server does not support SSL", () => {
    expect(
      describeConnectionFailure(new Error("The server does not support SSL connections")),
    ).toContain('SSL mode to "disable"');
  });

  it("falls back to a generic message without leaking input", () => {
    const secret = "postgres://alice:topsecret@localhost/db";
    const message = describeConnectionFailure(new Error(`failed to connect using ${secret}`));

    expect(message).not.toContain("topsecret");
    expect(message).not.toContain("alice");
    expect(message).toContain("Could not connect to PostgreSQL");
  });

  it("handles non-error values", () => {
    expect(describeConnectionFailure("boom")).toContain("Could not connect to PostgreSQL");
    expect(describeConnectionFailure(undefined)).toContain("Could not connect to PostgreSQL");
  });
});
