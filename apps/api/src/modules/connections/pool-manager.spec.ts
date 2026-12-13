import { beforeEach, describe, expect, it, vi } from "vitest";

const pg = vi.hoisted(() => {
  class FakePool {
    static readonly instances: FakePool[] = [];
    static queryImpl: (sql: string) => Promise<{ rows: unknown[] }> = async () => ({ rows: [] });

    readonly config: Record<string, unknown>;
    readonly queries: string[] = [];
    readonly listeners = new Map<string, (error: unknown) => void>();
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

    on(event: string, listener: (error: unknown) => void): this {
      this.listeners.set(event, listener);

      return this;
    }

    emitError(error: unknown): void {
      this.listeners.get("error")?.(error);
    }
  }

  return { FakePool };
});

vi.mock("pg", () => ({ Pool: pg.FakePool }));

const { ConnectionAttemptError } = await import("./connection-errors.js");
const { ConnectionPoolManager } = await import("./pool-manager.js");

const config = {
  host: "db.internal",
  port: 5432,
  database: "app",
  username: "rowscope",
  password: "s3cret",
  sslMode: "disable" as const,
};

describe("ConnectionPoolManager", () => {
  let manager: InstanceType<typeof ConnectionPoolManager>;

  beforeEach(() => {
    pg.FakePool.instances.length = 0;
    pg.FakePool.queryImpl = async () => ({ rows: [] });
    manager = new ConnectionPoolManager();
  });

  it("only reports connected after a real query succeeds", async () => {
    expect(manager.getState("connection-1").status).toBe("disconnected");

    const state = await manager.connect("connection-1", config);

    expect(state.status).toBe("connected");
    expect(manager.getState("connection-1").status).toBe("connected");
    expect(pg.FakePool.instances[0]?.queries).toEqual(["SELECT 1"]);
    expect(pg.FakePool.instances[0]?.config).toMatchObject({
      max: 5,
      connectionTimeoutMillis: 10_000,
      application_name: "RowScope",
    });
  });

  it("reuses an existing verified pool instead of creating duplicates", async () => {
    await manager.connect("connection-1", config);
    await manager.connect("connection-1", { ...config, host: "other.internal" });

    expect(pg.FakePool.instances).toHaveLength(1);
    expect(pg.FakePool.instances[0]?.queries).toEqual(["SELECT 1"]);
  });

  it("serializes concurrent connect calls into a single pool", async () => {
    const results = await Promise.all([
      manager.connect("connection-1", config),
      manager.connect("connection-1", config),
    ]);

    expect(results.map((state) => state.status)).toEqual(["connected", "connected"]);
    expect(pg.FakePool.instances).toHaveLength(1);
  });

  it("reports failures, closes the failed pool, and exposes a sanitized error", async () => {
    pg.FakePool.queryImpl = async () => {
      throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    };

    const error = await manager.connect("connection-1", config).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConnectionAttemptError);
    expect((error as InstanceType<typeof ConnectionAttemptError>).safeMessage).toContain(
      "Connection refused",
    );
    expect((error as Error).message).not.toContain("s3cret");
    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);

    const state = manager.getState("connection-1");

    expect(state.status).toBe("error");
    expect(state.lastError).toContain("Connection refused");
  });

  it("retries with a new pool after a failed attempt", async () => {
    pg.FakePool.queryImpl = async () => {
      throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
    };

    await manager.connect("connection-1", config).catch(() => undefined);
    pg.FakePool.queryImpl = async () => ({ rows: [] });

    expect((await manager.connect("connection-1", config)).status).toBe("connected");
    expect(pg.FakePool.instances).toHaveLength(2);
    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);
  });

  it("closes the pool and clears state on disconnect", async () => {
    await manager.connect("connection-1", config);

    const state = await manager.disconnect("connection-1");

    expect(state.status).toBe("disconnected");
    expect(manager.getState("connection-1").status).toBe("disconnected");
    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);

    expect((await manager.disconnect("connection-1")).status).toBe("disconnected");
    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);
  });

  it("clears an error state on disconnect without a pool", async () => {
    pg.FakePool.queryImpl = async () => {
      throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
    };
    await manager.connect("connection-1", config).catch(() => undefined);

    await manager.disconnect("connection-1");

    expect(manager.getState("connection-1").status).toBe("disconnected");
  });

  it("marks the connection as errored when an idle pool client fails", async () => {
    await manager.connect("connection-1", config);

    pg.FakePool.instances[0]?.emitError(
      Object.assign(new Error("server closed the connection"), { code: "ECONNRESET" }),
    );

    const state = manager.getState("connection-1");

    expect(state.status).toBe("error");
    expect(state.lastError).toContain("reset");
  });

  it("closes every pool during shutdown", async () => {
    await manager.connect("connection-1", config);
    await manager.connect("connection-2", config);

    await manager.closeAll();

    expect(pg.FakePool.instances.map((pool) => pool.endCalls)).toEqual([1, 1]);
    expect(manager.getState("connection-1").status).toBe("disconnected");
    expect(manager.getState("connection-2").status).toBe("disconnected");
  });

  it("closes every pool through the module destroy hook", async () => {
    await manager.connect("connection-1", config);

    await manager.onModuleDestroy();

    expect(pg.FakePool.instances[0]?.endCalls).toBe(1);
  });
});
