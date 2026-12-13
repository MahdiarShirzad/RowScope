import { beforeEach, describe, expect, it, vi } from "vitest";

const pg = vi.hoisted(() => {
  class FakePool {
    static readonly instances: FakePool[] = [];
    static queryImpl: (sql: string) => Promise<{ rows: unknown[] }> = async () => ({ rows: [] });

    readonly config: Record<string, unknown>;
    readonly queries: string[] = [];
    endCalls = 0;

    constructor(config: Record<string, unknown>) {
      this.config = config;
      FakePool.instances.push(this);
    }

    async query(sql: string): Promise<{ rows: unknown[] }> {
      this.queries.push(sql);

      return FakePool.queryImpl(sql);
    }

    async end(): Promise<void> {
      this.endCalls += 1;
    }

    on(): this {
      return this;
    }
  }

  return { FakePool };
});

vi.mock("pg", () => ({ Pool: pg.FakePool }));

const { ConnectionTester } = await import("./connection-tester.js");

const config = {
  host: "db.internal",
  port: 5432,
  database: "app",
  username: "rowscope",
  password: "s3cret",
  sslMode: "require" as const,
};

describe("ConnectionTester", () => {
  const tester = new ConnectionTester();

  beforeEach(() => {
    pg.FakePool.instances.length = 0;
    pg.FakePool.queryImpl = async () => ({ rows: [] });
  });

  it("verifies connectivity with SELECT 1 and reports server version", async () => {
    pg.FakePool.queryImpl = async (sql) =>
      sql === "SHOW server_version"
        ? { rows: [{ server_version: "16.2" }] }
        : { rows: [{ ok: 1 }] };

    const result = await tester.test(config);

    const pool = pg.FakePool.instances[0];

    expect(pool?.queries[0]).toBe("SELECT 1");
    expect(pool?.config).toMatchObject({
      host: "db.internal",
      port: 5432,
      database: "app",
      user: "rowscope",
      password: "s3cret",
      ssl: { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 10_000,
    });
    expect(result).toMatchObject({
      success: true,
      message: "Connection established successfully.",
      serverVersion: "16.2",
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("always closes the temporary pool after a successful test", async () => {
    await tester.test(config);

    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);
  });

  it("returns a sanitized failure and still closes the pool", async () => {
    pg.FakePool.queryImpl = async () => {
      throw Object.assign(new Error('password authentication failed for user "rowscope"'), {
        code: "28P01",
      });
    };

    const result = await tester.test(config);

    expect(result.success).toBe(false);
    expect(result.message).toContain("Authentication failed");
    expect(JSON.stringify(result)).not.toContain("s3cret");
    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);
  });

  it("treats an unavailable version query as non-fatal", async () => {
    pg.FakePool.queryImpl = async (sql) => {
      if (sql === "SHOW server_version") {
        throw new Error("permission denied");
      }

      return { rows: [] };
    };

    const result = await tester.test(config);

    expect(result.success).toBe(true);
    expect(result.serverVersion).toBeUndefined();
  });

  it("creates a fresh pool for every test and never registers a connection", async () => {
    await tester.test(config);
    await tester.test(config);

    expect(pg.FakePool.instances).toHaveLength(2);
    expect(pg.FakePool.instances.every((pool) => pool.endCalls === 1)).toBe(true);
  });
});
