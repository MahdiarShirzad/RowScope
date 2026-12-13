import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { databaseQueriesPath, queryCancelPath, queryHistoryPath } from "@rowscope/shared-types";
import type { Pool, PoolClient, QueryResult } from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module.js";
import { ConnectionService } from "../connections/connections.service.js";
import { ExplorerService } from "../explorer/explorer.service.js";
import { QueryHistoryRepository } from "./query-history-repository.js";

const connectionId = "5f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";
const executionId = "6f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";

type QueryConfig = {
  callback?: (error: Error | null, result: QueryResult | QueryResult[]) => void;
};

class ScriptedClient {
  readonly connectionParameters = {
    host: "127.0.0.1",
    port: 1,
    database: "rowscope_demo",
    user: "test",
  };
  readonly queries: string[] = [];
  result: QueryResult | QueryResult[] | Error = {
    command: "SELECT",
    fields: [
      { name: "id", dataTypeID: 23 },
      { name: "label", dataTypeID: 25 },
    ],
    rows: [[1, "one"]],
    rowCount: 1,
  } as unknown as QueryResult;
  hold = false;
  started: (() => void) | null = null;
  pending: QueryConfig | null = null;

  async query(config: string | QueryConfig): Promise<QueryResult> {
    if (typeof config === "string") {
      this.queries.push(config);

      return { rows: [], fields: [] } as unknown as QueryResult;
    }

    this.queries.push("SQL");
    this.pending = config;
    this.started?.();

    if (!this.hold) {
      setImmediate(() => {
        if (this.result instanceof Error) {
          config.callback?.(this.result, {} as QueryResult);
        } else {
          config.callback?.(null, this.result);
        }
      });
    }

    return { rows: [], fields: [] } as unknown as QueryResult;
  }

  cancel(_client: unknown, query: QueryConfig): void {
    query.callback?.(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
      {} as QueryResult,
    );
  }

  setTypeParser(): void {}

  getTransactionStatus(): "I" | "T" | "E" {
    return "I";
  }

  release(): void {}
}

class ScriptedPool {
  client = new ScriptedClient();
  startedPromise = new Promise<void>((resolve) => {
    this.client.started = resolve;
  });

  async connect(): Promise<PoolClient> {
    return this.client as unknown as PoolClient;
  }
}

describe("SQL Workspace API (e2e)", () => {
  let app: INestApplication;
  let dataDirectory: string;
  let pool: ScriptedPool;
  let history: QueryHistoryRepository;

  const server = () => request(app.getHttpServer());
  const queriesPath = () => databaseQueriesPath(connectionId, "rowscope_demo");

  beforeAll(async () => {
    dataDirectory = mkdtempSync(join(tmpdir(), "rowscope-sql-"));
    process.env.ROWSCOPE_DATA_DIR = dataDirectory;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConnectionService)
      .useValue({
        nameFor: () => "Local development",
        requireActiveConfig: async () => ({ database: "rowscope_demo" }),
      })
      .overrideProvider(ExplorerService)
      .useValue({
        requireTargetPool: async () => pool as unknown as Pool,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
    history = app.get(QueryHistoryRepository);
  });

  afterAll(async () => {
    await app.close();
    delete process.env.ROWSCOPE_DATA_DIR;
    rmSync(dataDirectory, { recursive: true, force: true });
  });

  beforeEach(() => {
    pool = new ScriptedPool();
    history.clear({ connectionId });
  });

  it("executes SQL and returns typed rows plus persistent history", async () => {
    const response = await server()
      .post(queriesPath())
      .send({ executionId, sql: "SELECT id, label FROM widgets" })
      .expect(201);

    expect(response.body).toMatchObject({
      executionId,
      database: "rowscope_demo",
      status: "success",
      returnedRows: 1,
      truncated: false,
      transactionRolledBack: false,
      results: [
        {
          command: "SELECT",
          columns: [
            { name: "id", dataType: "integer", dataTypeId: 23 },
            { name: "label", dataType: "text", dataTypeId: 25 },
          ],
          rows: [[1, "one"]],
          returnedRows: 1,
          affectedRows: 1,
        },
      ],
    });
    expect(pool.client.queries[0]).toMatch(/^SET statement_timeout = /);

    const historyResponse = await server().get(queryHistoryPath(connectionId)).expect(200);

    expect(historyResponse.body).toHaveLength(1);
    expect(historyResponse.body[0]).toMatchObject({
      connectionName: "Local development",
      database: "rowscope_demo",
      sql: "SELECT id, label FROM widgets",
      status: "success",
      rowCount: 1,
      errorMessage: null,
    });
    expect(JSON.stringify(historyResponse.body)).not.toContain("127.0.0.1");
    expect(JSON.stringify(historyResponse.body)).not.toContain("postgres");
  });

  it("returns safe SQL errors with a SQLSTATE and position", async () => {
    pool.client.result = Object.assign(new Error("syntax error at or near SECRET"), {
      code: "42601",
      position: "8",
    });

    const response = await server()
      .post(queriesPath())
      .send({ executionId, sql: "SELECT SECRET" })
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      code: "42601",
      position: 8,
    });
    expect(response.body.message).toMatch(/syntax error/);
    expect(response.body.message).not.toContain("SECRET");

    const historyResponse = await server().get(queryHistoryPath(connectionId)).expect(200);

    expect(historyResponse.body[0]).toMatchObject({ status: "error" });
    expect(historyResponse.body[0].errorMessage).not.toContain("SECRET");
  });

  it("cancels a running execution and records the cancellation", async () => {
    pool.client.hold = true;
    const running = server()
      .post(queriesPath())
      .send({ executionId, sql: "SELECT pg_sleep(30)" })
      .then((response) => response);

    await pool.startedPromise;

    const cancel = await server()
      .post(queryCancelPath(connectionId, "rowscope_demo", executionId))
      .send({})
      .expect(201);

    expect(cancel.body).toEqual({ cancelled: true });

    // Simulate PostgreSQL completing the cancel request on the held query.
    pool.client.pending?.callback?.(
      Object.assign(new Error("canceling statement due to user request"), { code: "57014" }),
      {} as QueryResult,
    );

    const finished = await running;

    expect(finished.status).toBe(201);
    expect(finished.body).toMatchObject({ status: "cancelled", results: [] });

    const historyResponse = await server().get(queryHistoryPath(connectionId)).expect(200);

    expect(historyResponse.body[0]).toMatchObject({ status: "cancelled" });
  });

  it("searches and clears history for the connection", async () => {
    await server().post(queriesPath()).send({ executionId, sql: "SELECT 1" }).expect(201);

    const search = await server()
      .get(`${queryHistoryPath(connectionId)}?search=SELECT`)
      .expect(200);

    expect(search.body).toHaveLength(1);

    const cleared = await server().delete(queryHistoryPath(connectionId)).expect(200);

    expect(cleared.body).toEqual({ deleted: 1 });
    expect((await server().get(queryHistoryPath(connectionId)).expect(200)).body).toEqual([]);
  });

  it("validates SQL input, IDs, and query parameters", async () => {
    await server().post(queriesPath()).send({ executionId, sql: "" }).expect(400);
    await server().post(queriesPath()).send({ sql: "SELECT 1" }).expect(400);
    await server()
      .post(queriesPath())
      .send({ executionId: "not-a-uuid", sql: "SELECT 1" })
      .expect(400);
    await server()
      .post(queriesPath())
      .send({ executionId, sql: "SELECT 1", extra: true })
      .expect(400);
    await server()
      .post(databaseQueriesPath("not-a-uuid", "rowscope_demo"))
      .send({ executionId, sql: "SELECT 1" })
      .expect(400);
    await server()
      .get(`${queryHistoryPath(connectionId)}?limit=500`)
      .expect(400);
    await server()
      .get(`${queryHistoryPath(connectionId)}?unknown=1`)
      .expect(400);
  });

  it("reports an unknown cancellation as false", async () => {
    const response = await server()
      .post(queryCancelPath(connectionId, "rowscope_demo", executionId))
      .send({})
      .expect(201);

    expect(response.body).toEqual({ cancelled: false });
  });
});
