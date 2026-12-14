import { ConflictException, RequestTimeoutException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { Pool, PoolClient, QueryResult } from "pg";
import { describe, expect, it, vi } from "vitest";

import type { ConnectionService } from "../connections/connections.service.js";
import type { ExplorerService } from "../explorer/explorer.service.js";
import type { QueryHistoryRepository } from "./query-history-repository.js";
import { SqlExecutionService } from "./sql-execution.service.js";

const connectionId = "11111111-1111-4111-8111-111111111111";
const executionId = "22222222-2222-4222-8222-222222222222";

type QueryLike = {
  values?: unknown[];
  callback?: (error: Error | null, result: QueryResult | QueryResult[]) => void;
};

class FakeClient {
  connectionParameters = { host: "127.0.0.1", port: 1, database: "app", user: "test" };
  released = false;
  transactionStatus: "I" | "T" | "E" = "I";
  pending: QueryLike | null = null;
  readonly queries: string[] = [];

  constructor(private readonly onQuery: () => void) {}

  async query(config: string | QueryLike): Promise<QueryResult> {
    if (typeof config === "string") {
      this.queries.push(config);

      return { rows: [], fields: [] } as unknown as QueryResult;
    }

    this.pending = config;
    this.onQuery();

    return { rows: [], fields: [] } as unknown as QueryResult;
  }

  cancel(_client: unknown, query: QueryLike): void {
    query.callback?.(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
      {} as QueryResult,
    );
  }

  setTypeParser(): void {}

  getTransactionStatus(): "I" | "T" | "E" {
    return this.transactionStatus;
  }

  release(): void {
    this.released = true;
  }
}

function resultSet(
  command: string,
  columns: Array<{ name: string; dataTypeID: number }>,
  rows: unknown[][],
  rowCount = rows.length,
): QueryResult {
  return {
    command,
    fields: columns,
    rows,
    rowCount,
  } as unknown as QueryResult;
}

function harness(options: { maxRows?: number; timeoutMs?: number } = {}) {
  let client: FakeClient | null = null;
  let resolveStarted: (() => void) | null = null;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  const history = { insert: vi.fn() };
  const pool = {
    connect: async () => {
      client = new FakeClient(() => resolveStarted?.());
      return client as unknown as PoolClient;
    },
  } as unknown as Pool;
  const service = new SqlExecutionService(
    {
      requireTargetPool: async () => pool,
    } as unknown as ExplorerService,
    { nameFor: () => "Local" } as unknown as ConnectionService,
    history as unknown as QueryHistoryRepository,
    {
      get: (key: string) =>
        key === "ROWSCOPE_SQL_MAX_ROWS"
          ? (options.maxRows ?? 1_000)
          : key === "ROWSCOPE_SQL_TIMEOUT_MS"
            ? (options.timeoutMs ?? 30_000)
            : undefined,
    } as unknown as ConfigService,
  );

  return {
    service,
    history,
    waitForQuery: () => started,
    getClient: () => {
      if (!client) {
        throw new Error("Client was not connected.");
      }

      return client;
    },
    respond: (result: QueryResult | QueryResult[]) => {
      client?.pending?.callback?.(null, result);
    },
    fail: (error: Error) => {
      client?.pending?.callback?.(error, {} as QueryResult);
    },
  };
}

function execute(context: ReturnType<typeof harness>, sql = "SELECT 1") {
  return context.service.execute(connectionId, "app", { executionId, sql });
}

describe("SqlExecutionService", () => {
  it("returns rows with types, values, duration, and history", async () => {
    const context = harness();
    const running = execute(context, "SELECT id, amount FROM payments");
    await context.waitForQuery();

    context.respond(
      resultSet(
        "SELECT",
        [
          { name: "id", dataTypeID: 23 },
          { name: "amount", dataTypeID: 1700 },
        ],
        [[1, "12345678901234567890.1234"]],
      ),
    );

    const response = await running;

    expect(response.status).toBe("success");
    expect(response.returnedRows).toBe(1);
    expect(response.results[0]).toMatchObject({
      command: "SELECT",
      returnedRows: 1,
      affectedRows: 1,
      truncated: false,
      columns: [
        { name: "id", dataType: "integer", dataTypeId: 23 },
        { name: "amount", dataType: "numeric", dataTypeId: 1700 },
      ],
      rows: [[1, "12345678901234567890.1234"]],
    });
    expect(context.getClient().queries[0]).toMatch(/^SET statement_timeout = \d+$/);
    expect(context.getClient().released).toBe(true);
    expect(context.history.insert).toHaveBeenCalledWith(
      expect.objectContaining({ status: "success", connectionName: "Local", rowCount: 1 }),
    );
  });

  it("keeps duplicate column names because rows are arrays", async () => {
    const context = harness();
    const running = execute(context);
    await context.waitForQuery();
    context.respond(
      resultSet(
        "SELECT",
        [
          { name: "id", dataTypeID: 23 },
          { name: "id", dataTypeID: 23 },
        ],
        [[1, 2]],
      ),
    );

    const response = await running;

    expect(response.results[0]?.columns.map((column) => column.name)).toEqual(["id", "id"]);
    expect(response.results[0]?.rows).toEqual([[1, 2]]);
  });

  it("passes bound parameters to PostgreSQL instead of SQL text", async () => {
    const context = harness();
    const running = context.service.execute(connectionId, "app", {
      executionId,
      sql: "SELECT $1::int + $2::int AS total",
      parameters: [2, 3],
    });
    await context.waitForQuery();

    expect(context.getClient().pending?.values).toEqual([2, 3]);
    context.respond(resultSet("SELECT", [{ name: "total", dataTypeID: 23 }], [[5]]));

    const response = await running;

    expect(response.results[0]?.rows).toEqual([[5]]);
  });

  it("truncates at the configured row limit and flags the result", async () => {
    const context = harness({ maxRows: 2 });
    const running = execute(context);
    await context.waitForQuery();
    context.respond(
      resultSet("SELECT", [{ name: "n", dataTypeID: 23 }], [[1], [2], [3], [4], [5]]),
    );

    const response = await running;

    expect(response.returnedRows).toBe(2);
    expect(response.truncated).toBe(true);
    expect(response.results[0]?.truncated).toBe(true);
    expect(response.results[0]?.rows).toEqual([[1], [2]]);
  });

  it("passes multiple result sets through in order", async () => {
    const context = harness();
    const running = execute(context, "UPDATE t SET x = 1; SELECT id FROM t");
    await context.waitForQuery();
    context.respond([
      resultSet("UPDATE", [], [], 3),
      resultSet("SELECT", [{ name: "id", dataTypeID: 23 }], [[1]]),
    ]);

    const response = await running;

    expect(response.results.map((entry) => entry.command)).toEqual(["UPDATE", "SELECT"]);
    expect(response.results[0]?.affectedRows).toBe(3);
    expect(response.returnedRows).toBe(1);
  });

  it("maps SQL failures to a safe error and stores an error history row", async () => {
    const context = harness();
    const running = execute(context, "SELECT * FROM secret_table");
    await context.waitForQuery();
    context.fail(
      Object.assign(new Error("relation secret_table does not exist"), {
        code: "42P01",
        position: "15",
      }),
    );

    await expect(running).rejects.toThrow(/table or view/);

    expect(context.history.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "error",
        errorMessage: expect.stringMatching(/table or view/),
      }),
    );
    expect(context.getClient().released).toBe(true);
  });

  it("cancels the active query and reports a cancelled result", async () => {
    const context = harness();
    const running = execute(context, "SELECT pg_sleep(30)");
    await context.waitForQuery();

    await expect(context.service.cancel(connectionId, "app", executionId)).resolves.toEqual({
      cancelled: true,
    });
    context.fail(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
    );

    await expect(running).resolves.toMatchObject({ status: "cancelled", results: [] });
    expect(context.getClient().released).toBe(true);
    expect(context.history.insert).toHaveBeenCalledWith(
      expect.objectContaining({ status: "cancelled" }),
    );
  });

  it("does not cancel another connection or unknown execution", async () => {
    const context = harness();
    const running = execute(context, "SELECT pg_sleep(30)");
    await context.waitForQuery();

    await expect(
      context.service.cancel("33333333-3333-4333-8333-333333333333", "app", executionId),
    ).resolves.toEqual({ cancelled: false });
    await expect(context.service.cancel(connectionId, "other", executionId)).resolves.toEqual({
      cancelled: false,
    });
    await context.service.cancel(connectionId, "app", executionId);
    context.fail(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
    );
    await running;

    expect(context.getClient().released).toBe(true);
  });

  it("reports timeouts when no cancellation was requested", async () => {
    const context = harness();
    const running = execute(context, "SELECT pg_sleep(60)");
    await context.waitForQuery();
    context.fail(
      Object.assign(new Error("canceling statement due to statement timeout"), {
        code: "57014",
      }),
    );

    await expect(running).rejects.toBeInstanceOf(RequestTimeoutException);
    expect(context.getClient().released).toBe(true);
  });

  it("rolls back an open transaction and reports it", async () => {
    const context = harness();
    const running = execute(context, "BEGIN");
    await context.waitForQuery();
    context.getClient().transactionStatus = "T";
    context.respond(resultSet("SELECT", [], []));

    const response = await running;

    expect(response.transactionRolledBack).toBe(true);
    expect(context.getClient().queries).toContain("ROLLBACK");
    expect(context.getClient().released).toBe(true);
  });

  it("rejects a duplicate execution id while the first query is active", async () => {
    const context = harness();
    const first = execute(context, "SELECT pg_sleep(30)");
    await context.waitForQuery();

    await expect(execute(context, "SELECT 2")).rejects.toBeInstanceOf(ConflictException);

    await context.service.cancel(connectionId, "app", executionId);
    context.fail(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
    );
    await first;
  });

  it("records connection failures", async () => {
    const history = { insert: vi.fn() };
    const service = new SqlExecutionService(
      {
        requireTargetPool: async () => {
          throw new Error("connection down");
        },
      } as unknown as ExplorerService,
      { nameFor: () => "Local" } as unknown as ConnectionService,
      history as unknown as QueryHistoryRepository,
      { get: () => undefined } as unknown as ConfigService,
    );

    await expect(
      service.execute(connectionId, "app", { executionId, sql: "SELECT 1" }),
    ).rejects.toThrow(/could not be executed/);
    expect(history.insert).toHaveBeenCalledWith(expect.objectContaining({ status: "error" }));
  });
});
