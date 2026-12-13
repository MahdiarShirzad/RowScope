import { describe, expect, it } from "vitest";

import {
  buildPoolConfig,
  ConnectionConfigError,
  resolveConnectionInput,
  resolveConnectionUri,
  sslConfigForMode,
} from "./connection-config.js";

const fieldsInput = {
  method: "fields" as const,
  host: "db.internal",
  port: 5432,
  database: "app",
  username: "rowscope",
  password: "p@ss word",
  sslMode: "verify-full" as const,
};

describe("resolveConnectionInput", () => {
  it("passes through individual fields", () => {
    expect(resolveConnectionInput(fieldsInput)).toEqual({
      host: "db.internal",
      port: 5432,
      database: "app",
      username: "rowscope",
      password: "p@ss word",
      sslMode: "verify-full",
    });
  });

  it("omits an absent password", () => {
    const resolved = resolveConnectionInput({ ...fieldsInput, password: undefined });

    expect("password" in resolved).toBe(true);
    expect(resolved.password).toBeUndefined();
  });

  it("parses a PostgreSQL URI and extracts credentials", () => {
    const resolved = resolveConnectionUri(
      "postgresql://alice:s3cret%21@db.example.com:6543/analytics?sslmode=require",
    );

    expect(resolved).toEqual({
      host: "db.example.com",
      port: 6543,
      database: "analytics",
      username: "alice",
      password: "s3cret!",
      sslMode: "require",
    });
  });

  it("defaults the URI port to 5432", () => {
    expect(resolveConnectionUri("postgres://alice@localhost/app").port).toBe(5432);
  });

  it("treats an empty URI password as absent", () => {
    expect(resolveConnectionUri("postgres://alice:@localhost/app").password).toBeUndefined();
  });

  it("supports ssl=true as verified TLS and ssl=false as disabled", () => {
    expect(resolveConnectionUri("postgres://alice@localhost/app?ssl=true").sslMode).toBe(
      "verify-full",
    );
    expect(resolveConnectionUri("postgres://alice@localhost/app?ssl=false").sslMode).toBe(
      "disable",
    );
  });

  it("defaults to disabled TLS", () => {
    expect(resolveConnectionUri("postgres://alice@localhost/app").sslMode).toBe("disable");
  });

  it("rejects unsupported sslmode values", () => {
    expect(() => resolveConnectionUri("postgres://alice@localhost/app?sslmode=prefer")).toThrow(
      ConnectionConfigError,
    );
    expect(() => resolveConnectionUri("postgres://alice@localhost/app?sslmode=verify-ca")).toThrow(
      /not supported/,
    );
  });

  it("rejects unknown query parameters without echoing values", () => {
    const uri = "postgres://alice:topsecret@localhost/app?sslcert=%2Fetc%2Fpasswd";

    expect(() => resolveConnectionUri(uri)).toThrow(/parameter "sslcert" is not supported/);

    try {
      resolveConnectionUri(uri);
    } catch (error) {
      expect(String(error)).not.toContain("topsecret");
    }
  });

  it("rejects malformed and non-postgres URIs", () => {
    expect(() => resolveConnectionUri("not a uri")).toThrow(ConnectionConfigError);
    expect(() => resolveConnectionUri("mysql://alice@localhost/app")).toThrow(/postgres/);
  });

  it("requires host, username, and database", () => {
    expect(() => resolveConnectionUri("postgres://localhost")).toThrow(/username/);
    expect(() => resolveConnectionUri("postgres://alice@localhost")).toThrow(/database/);
  });

  it("rejects invalid ports", () => {
    expect(() => resolveConnectionUri("postgres://alice@localhost:0/app")).toThrow(/port/);
    expect(() => resolveConnectionUri("postgres://alice@localhost:70000/app")).toThrow(
      ConnectionConfigError,
    );
  });

  it("does not retain the raw URI anywhere in the result", () => {
    const uri = "postgres://alice:hunter2@localhost/app?sslmode=disable";
    const resolved = resolveConnectionUri(uri);

    expect(JSON.stringify(resolved)).not.toContain(uri);
    expect(resolved).not.toHaveProperty("uri");
    expect(resolved.password).toBe("hunter2");
  });
});

describe("sslConfigForMode", () => {
  it("maps SSL modes to node-postgres TLS options", () => {
    expect(sslConfigForMode("disable")).toBe(false);
    expect(sslConfigForMode("require")).toEqual({ rejectUnauthorized: false });
    expect(sslConfigForMode("verify-full")).toEqual({ rejectUnauthorized: true });
  });
});

describe("buildPoolConfig", () => {
  it("maps the resolved configuration onto bounded pool settings", () => {
    const config = buildPoolConfig({
      host: "db.internal",
      port: 5432,
      database: "app",
      username: "rowscope",
      password: "secret",
      sslMode: "require",
    });

    expect(config).toMatchObject({
      host: "db.internal",
      port: 5432,
      database: "app",
      user: "rowscope",
      password: "secret",
      ssl: { rejectUnauthorized: false },
      application_name: "RowScope",
      max: 5,
      connectionTimeoutMillis: 10_000,
    });
  });
});
