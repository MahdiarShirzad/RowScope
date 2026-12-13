import { describe, expect, it } from "vitest";

import {
  connectionIdSchema,
  connectionSummarySchema,
  createConnectionSchema,
  testConnectionSchema,
  updateConnectionSchema,
} from "./connections.js";

const fieldsPayload = {
  name: "Local Development",
  method: "fields" as const,
  host: "127.0.0.1",
  port: 5432,
  database: "app",
  username: "postgres",
  password: "s3cret",
  sslMode: "disable" as const,
};

const summaryPayload = {
  id: "1a6f9f34-8a4e-4f2a-9d6b-7c3b9f0f1a2b",
  name: "Local Development",
  host: "127.0.0.1",
  port: 5432,
  database: "app",
  username: "postgres",
  sslMode: "disable" as const,
  hasPassword: true,
  status: "disconnected" as const,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("createConnectionSchema", () => {
  it("accepts individual fields", () => {
    const parsed = createConnectionSchema.safeParse(fieldsPayload);

    expect(parsed.success).toBe(true);
  });

  it("applies defaults for port and SSL mode", () => {
    const parsed = createConnectionSchema.parse({
      ...fieldsPayload,
      port: undefined,
      sslMode: undefined,
    });

    expect(parsed).toMatchObject({ port: 5432, sslMode: "disable" });
  });

  it("coerces numeric strings for the port", () => {
    const parsed = createConnectionSchema.parse({ ...fieldsPayload, port: "6543" });

    expect(parsed).toMatchObject({ port: 6543 });
  });

  it("trims the connection name and rejects blank names", () => {
    expect(createConnectionSchema.parse({ ...fieldsPayload, name: "  Local  " })).toMatchObject({
      name: "Local",
    });
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, name: "   " }).success).toBe(false);
  });

  it("rejects out-of-range ports", () => {
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, port: 0 }).success).toBe(false);
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, port: 65_536 }).success).toBe(
      false,
    );
  });

  it("rejects empty passwords so edits cannot erase stored credentials", () => {
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, password: "" }).success).toBe(
      false,
    );
  });

  it("allows passwordless configurations", () => {
    expect(
      createConnectionSchema.safeParse({ ...fieldsPayload, password: undefined }).success,
    ).toBe(true);
  });

  it("rejects unknown properties", () => {
    expect(
      createConnectionSchema.safeParse({ ...fieldsPayload, credentialId: "attacker" }).success,
    ).toBe(false);
  });

  it("rejects hosts containing whitespace", () => {
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, host: "db example" }).success).toBe(
      false,
    );
  });

  it("accepts PostgreSQL URIs", () => {
    expect(
      createConnectionSchema.safeParse({
        name: "Cloud",
        method: "uri",
        uri: "postgresql://alice:secret@db.example.com:6432/analytics?sslmode=require",
      }).success,
    ).toBe(true);
  });

  it("rejects non-PostgreSQL URI schemes", () => {
    expect(
      createConnectionSchema.safeParse({
        name: "Cloud",
        method: "uri",
        uri: "mysql://alice@localhost/app",
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported SSL modes", () => {
    expect(createConnectionSchema.safeParse({ ...fieldsPayload, sslMode: "prefer" }).success).toBe(
      false,
    );
  });
});

describe("updateConnectionSchema", () => {
  it("allows omitting the password to preserve the stored value", () => {
    const parsed = updateConnectionSchema.safeParse({ ...fieldsPayload, password: undefined });

    expect(parsed.success).toBe(true);
  });
});

describe("testConnectionSchema", () => {
  it("does not accept a saved connection name", () => {
    expect(testConnectionSchema.safeParse(fieldsPayload).success).toBe(false);
  });

  it("accepts field and URI configurations", () => {
    const { name: _name, ...withoutName } = fieldsPayload;
    void _name;

    expect(testConnectionSchema.safeParse(withoutName).success).toBe(true);
    expect(
      testConnectionSchema.safeParse({
        method: "uri",
        uri: "postgres://alice:secret@localhost/app",
      }).success,
    ).toBe(true);
  });
});

describe("connectionSummarySchema", () => {
  it("accepts the public summary shape", () => {
    expect(connectionSummarySchema.safeParse(summaryPayload).success).toBe(true);
  });

  it("rejects leaked sensitive fields", () => {
    expect(
      connectionSummarySchema.safeParse({ ...summaryPayload, password: "s3cret" }).success,
    ).toBe(false);
    expect(
      connectionSummarySchema.safeParse({ ...summaryPayload, credentialId: "credential" }).success,
    ).toBe(false);
  });
});

describe("connectionIdSchema", () => {
  it("only accepts UUIDs", () => {
    expect(connectionIdSchema.safeParse("1a6f9f34-8a4e-4f2a-9d6b-7c3b9f0f1a2b").success).toBe(true);
    expect(connectionIdSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});
