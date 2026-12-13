import { RequestTimeoutException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { Pool } from "pg";
import { Pool as PgPool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectionService } from "../connections/connections.service.js";
import type { ExplorerService } from "../explorer/explorer.service.js";
import type { QueryHistoryRepository } from "./query-history-repository.js";
import { SqlExecutionService } from "./sql-execution.service.js";

/**
 * Optional verification against real PostgreSQL. Enable with
 * ROWSCOPE_TEST_DATABASE_URL pointing at a disposable database.
 */
const databaseUrl = process.env.ROWSCOPE_TEST_DATABASE_URL;
const connectionId = "11111111-1111-4111-8111-111111111111";
const table = `rowscope_sql_${Date.now()}`;

describe.skipIf(!databaseUrl)("SQL workspace with real PostgreSQL", () => {
  let pool: Pool;
  let history: { insert: ReturnType<typeof vi.fn> };

  function service(timeoutMs = 5_000, maxRows = 1_000): SqlExecutionService {
    return new SqlExecutionService(
      {
        requireTargetPool: async () => pool,
      } as unknown as ExplorerService,
      { nameFor: () => "Integration" } as unknown as ConnectionService,
      history as unknown as QueryHistoryRepository,
      {
        get: (key: string) =>
          key === "ROWSCOPE_SQL_TIMEOUT_MS"
            ? timeoutMs
            : key === "ROWSCOPE_SQL_MAX_ROWS"
              ? maxRows
              : undefined,
      } as unknown as ConfigService,
    );
  }

  beforeAll(async () => {
    pool = new PgPool({ connectionString: databaseUrl });
    await pool.query(`CREATE TABLE ${table} (id serial PRIMARY KEY, note text)`);
  });

  afterAll(async () => {
    await pool.query(`DROP TABLE IF EXISTS ${table}`);
    await pool.end();
  });

  beforeEach(async () => {
    history = { insert: vi.fn() };
    await pool.query(`TRUNCATE ${table} RESTART IDENTITY`);
  });

  it("returns exact types, duplicate column names, NULL, JSON, and PostgreSQL date text", async () => {
    const response = await service().execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: `SELECT 1 AS value, 2 AS value, NULL::text AS missing,
                   9007199254740993::bigint AS big,
                   12345678901234567890.1234::numeric AS amount,
                   '{"a":1}'::jsonb AS payload,
                   DATE '2026-01-02' AS day`,
    });

    expect(response.status).toBe("success");
    expect(response.results).toHaveLength(1);
    expect(response.results[0]?.columns.map((column) => column.name)).toEqual([
      "value",
      "value",
      "missing",
      "big",
      "amount",
      "payload",
      "day",
    ]);
    expect(response.results[0]?.rows[0]).toEqual([
      1,
      2,
      null,
      "9007199254740993",
      "12345678901234567890.1234",
      { a: 1 },
      "2026-01-02",
    ]);
    expect(response.results[0]?.columns.map((column) => column.dataType)).toEqual([
      "integer",
      "integer",
      "text",
      "bigint",
      "numeric",
      "jsonb",
      "date",
    ]);
    expect(history.insert).toHaveBeenCalledWith(
      expect.objectContaining({ status: "success", rowCount: 1 }),
    );
  });

  it("caps rows and flags truncation", async () => {
    const response = await service(5_000, 3).execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: "SELECT generate_series(1, 5) AS n",
    });

    expect(response.truncated).toBe(true);
    expect(response.returnedRows).toBe(3);
    expect(response.results[0]?.truncated).toBe(true);
    expect(response.results[0]?.rows).toEqual([[1], [2], [3]]);
  });

  it("runs multiple statements and commits explicit transactions", async () => {
    const response = await service().execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: `BEGIN;
            INSERT INTO ${table} (note) VALUES ('committed') RETURNING id, note;
            COMMIT;`,
    });

    expect(response.transactionRolledBack).toBe(false);
    expect(response.results.length).toBeGreaterThanOrEqual(3);
    expect(response.results[1]?.rows[0]?.[1]).toBe("committed");

    const count = await pool.query(`SELECT count(*)::int AS count FROM ${table}`);

    expect(count.rows[0]?.count).toBe(1);
  });

  it("rolls back a script that leaves a transaction open", async () => {
    const response = await service().execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: `BEGIN; INSERT INTO ${table} (note) VALUES ('not committed');`,
    });

    expect(response.transactionRolledBack).toBe(true);

    const count = await pool.query(`SELECT count(*)::int AS count FROM ${table}`);

    expect(count.rows[0]?.count).toBe(0);
  });

  it("maps a real missing relation without raw driver text", async () => {
    await expect(
      service().execute(connectionId, "rowscope_demo", {
        executionId: crypto.randomUUID(),
        sql: "SELECT * FROM rowscope_missing_relation",
      }),
    ).rejects.toThrow(/table or view/);

    const response = await service().execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: "SELECT 1 AS still_works",
    });

    expect(response.results[0]?.rows).toEqual([[1]]);
    expect(history.insert).toHaveBeenLastCalledWith(expect.objectContaining({ status: "success" }));
  });

  it("enforces the configured statement timeout", async () => {
    await expect(
      service(150).execute(connectionId, "rowscope_demo", {
        executionId: crypto.randomUUID(),
        sql: "SELECT pg_sleep(2)",
      }),
    ).rejects.toBeInstanceOf(RequestTimeoutException);
  });

  it("cancels a running statement and releases the client", async () => {
    const local = service();
    const executionId = crypto.randomUUID();
    const running = local.execute(connectionId, "rowscope_demo", {
      executionId,
      sql: "SELECT pg_sleep(10)",
    });

    await new Promise((resolve) => setTimeout(resolve, 150));
    await expect(local.cancel(connectionId, "rowscope_demo", executionId)).resolves.toEqual({
      cancelled: true,
    });

    const response = await running;

    expect(response.status).toBe("cancelled");
    expect(response.durationMs).toBeLessThan(5_000);
    expect(history.insert).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));

    const after = await local.execute(connectionId, "rowscope_demo", {
      executionId: crypto.randomUUID(),
      sql: "SELECT 1",
    });

    expect(after.results[0]?.rows).toEqual([[1]]);
  });
});
