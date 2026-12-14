import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  databaseVisualQueriesPath,
  visualQueriesPath,
  visualQueryDuplicatePath,
  visualQueryExecutePath,
  visualQueryPath,
  type SqlExecutionResponse,
  type VisualQueryDefinition,
} from "@rowscope/shared-types";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppModule } from "../../app.module.js";
import { ExplorerService } from "../explorer/explorer.service.js";
import { SqlExecutionService } from "../queries/sql-execution.service.js";

const connectionId = "11111111-1111-4111-8111-111111111111";
const customersId = "22222222-2222-4222-8222-222222222222";
const ordersId = "33333333-3333-4333-8333-333333333333";

function definition(): VisualQueryDefinition {
  return {
    version: 1,
    sources: [
      {
        id: customersId,
        schema: "public",
        relation: "customers",
        alias: "c",
        position: { x: 0, y: 0 },
      },
      {
        id: ordersId,
        schema: "public",
        relation: "orders",
        alias: "o",
        position: { x: 320, y: 0 },
      },
    ],
    select: [
      {
        kind: "column",
        id: "44444444-4444-4444-8444-444444444444",
        column: { sourceId: customersId, column: "id" },
        alias: null,
      },
    ],
    joins: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        type: "left",
        leftSourceId: customersId,
        rightSourceId: ordersId,
        conditions: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            left: { sourceId: customersId, column: "id" },
            right: { sourceId: ordersId, column: "customer_id" },
            operator: "eq",
          },
        ],
      },
    ],
    where: {
      kind: "group",
      id: "77777777-7777-4777-8777-777777777777",
      combinator: "and",
      children: [
        {
          kind: "condition",
          id: "88888888-8888-4888-8888-888888888888",
          column: { sourceId: customersId, column: "name" },
          operator: "eq",
          value: "Acme",
          values: [],
          upperValue: null,
        },
      ],
    },
    groupBy: [],
    having: [],
    orderBy: [],
    limit: 10,
    offset: 0,
  };
}

function executionResponse(): SqlExecutionResponse {
  return {
    executionId: "99999999-9999-4999-8999-999999999999",
    database: "app",
    status: "success",
    results: [
      {
        command: "SELECT",
        columns: [{ name: "id", dataType: "integer", dataTypeId: 23 }],
        rows: [[1]],
        returnedRows: 1,
        affectedRows: 1,
        truncated: false,
      },
    ],
    returnedRows: 1,
    truncated: false,
    durationMs: 3,
    transactionRolledBack: false,
  };
}

const metadata = [
  {
    schema: "public",
    relation: "customers",
    kind: "table",
    columns: [{ name: "id" }, { name: "name" }],
  },
  {
    schema: "public",
    relation: "orders",
    kind: "table",
    columns: [{ name: "id" }, { name: "customer_id" }],
  },
];

describe("Visual Query Builder API (e2e)", () => {
  let app: INestApplication;
  let dataDirectory: string;
  let execute: ReturnType<typeof vi.fn>;

  const server = () => request(app.getHttpServer());

  beforeAll(async () => {
    dataDirectory = mkdtempSync(join(tmpdir(), "rowscope-builder-"));
    process.env.ROWSCOPE_DATA_DIR = dataDirectory;
    execute = vi.fn().mockImplementation(async () => executionResponse());

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ExplorerService)
      .useValue({
        queryBuilderSources: async () => metadata,
      })
      .overrideProvider(SqlExecutionService)
      .useValue({ execute })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.ROWSCOPE_DATA_DIR;
    rmSync(dataDirectory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    execute.mockClear();
    const existing = await server().get(visualQueriesPath(connectionId)).expect(200);

    for (const entry of existing.body as Array<{ id: string }>) {
      await server().delete(visualQueryPath(connectionId, entry.id)).expect(200);
    }
  });

  it("previews parameterized SQL from a visual definition", async () => {
    const response = await server()
      .post(`${databaseVisualQueriesPath(connectionId, "app")}/preview`)
      .send(definition())
      .expect(201);

    expect(response.body.sql).toContain('LEFT JOIN "public"."orders" AS "o"');
    expect(response.body.sql).toContain('WHERE "c"."name" = $1');
    expect(response.body.sql).toContain("LIMIT 10");
    expect(response.body.parameters).toEqual(["Acme"]);
  });

  it("executes through the existing SQL execution service", async () => {
    const executionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const response = await server()
      .post(visualQueryExecutePath(connectionId, "app"))
      .send({ executionId, query: definition() })
      .expect(201);

    expect(response.body.execution.results[0].rows).toEqual([[1]]);
    expect(response.body.parameters).toEqual(["Acme"]);
    expect(execute).toHaveBeenCalledWith(connectionId, "app", {
      executionId,
      sql: response.body.sql,
      parameters: ["Acme"],
    });
  });

  it("rejects invalid definitions and unknown metadata columns", async () => {
    await server()
      .post(`${databaseVisualQueriesPath(connectionId, "app")}/preview`)
      .send({ ...definition(), sources: [] })
      .expect(400);

    const unknown = definition();

    unknown.select[0] = {
      kind: "column",
      id: "44444444-4444-4444-8444-444444444444",
      column: { sourceId: customersId, column: "missing" },
      alias: null,
    };

    const response = await server()
      .post(`${databaseVisualQueriesPath(connectionId, "app")}/preview`)
      .send(unknown)
      .expect(400);

    expect(response.body.message).toMatch(/missing/);
    expect(execute).not.toHaveBeenCalled();
  });

  it("saves, lists, reopens, duplicates, and deletes queries", async () => {
    const created = await server()
      .post(visualQueriesPath(connectionId))
      .send({ name: "Customer orders", database: "app", definition: definition() })
      .expect(201);

    expect(created.body).toMatchObject({
      connectionId,
      database: "app",
      name: "Customer orders",
    });
    expect(created.body.definition.sources[0].position).toEqual({ x: 0, y: 0 });

    const list = await server()
      .get(`${visualQueriesPath(connectionId)}?database=app`)
      .expect(200);

    expect(list.body).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toMatch(/password|credential/i);

    const queryId = created.body.id as string;
    const updated = await server()
      .put(visualQueryPath(connectionId, queryId))
      .send({ name: "Customer report", definition: definition() })
      .expect(200);

    expect(updated.body.name).toBe("Customer report");

    const duplicate = await server()
      .post(visualQueryDuplicatePath(connectionId, queryId))
      .expect(201);

    expect(duplicate.body.name).toBe("Customer report (copy)");
    expect(duplicate.body.id).not.toBe(queryId);

    await server().delete(visualQueryPath(connectionId, queryId)).expect(200);
    expect(
      (
        await server()
          .get(`${visualQueriesPath(connectionId)}?database=app`)
          .expect(200)
      ).body,
    ).toHaveLength(1);
  });

  it("reports duplicate saved names as a conflict", async () => {
    const body = { name: "Same name", database: "app", definition: definition() };

    await server().post(visualQueriesPath(connectionId)).send(body).expect(201);
    await server().post(visualQueriesPath(connectionId)).send(body).expect(409);
  });

  it("returns not found for an unknown saved query", async () => {
    const unknownId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    await server().delete(visualQueryPath(connectionId, unknownId)).expect(404);
    await server().post(visualQueryDuplicatePath(connectionId, unknownId)).expect(404);
    await server()
      .put(visualQueryPath(connectionId, unknownId))
      .send({ name: "Missing", definition: definition() })
      .expect(404);
  });

  it("validates request bodies and identifiers", async () => {
    await server()
      .post(visualQueriesPath(connectionId))
      .send({ name: "Leak", database: "app", definition: definition(), password: "secret" })
      .expect(400);

    await server()
      .post(visualQueriesPath("not-a-uuid"))
      .send({ name: "Bad", database: "app", definition: definition() })
      .expect(400);

    await server()
      .get(`${visualQueriesPath(connectionId)}?unknown=1`)
      .expect(400);

    await server()
      .post(visualQueryExecutePath(connectionId, "app"))
      .send({ executionId: "not-a-uuid", query: definition() })
      .expect(400);
  });
});
