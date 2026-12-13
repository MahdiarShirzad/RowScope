import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { relationRowsPath } from "@rowscope/shared-types";
import type { Pool } from "pg";
import { Pool as PgPool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module.js";
import { ConnectionService } from "../connections/connections.service.js";
import { ConnectionPoolManager } from "../connections/pool-manager.js";

/**
 * Optional HTTP verification against real PostgreSQL, including catalog reads.
 * Enable it with ROWSCOPE_TEST_DATABASE_URL.
 */
const databaseUrl = process.env.ROWSCOPE_TEST_DATABASE_URL;
const connectionId = "3f9a1d4e-6b21-4c8f-9d55-0c2b7a61e9aa";

describe.skipIf(!databaseUrl)("data editor HTTP API with real PostgreSQL", () => {
  let app: INestApplication;
  let pool: Pool;

  const server = () => request(app.getHttpServer());
  const rowsPath = () => relationRowsPath(connectionId, "rowscope_demo", "public", "accounts");

  beforeAll(async () => {
    pool = new PgPool({ connectionString: databaseUrl });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConnectionService)
      .useValue({
        requireActiveConfig: async () => ({
          host: "127.0.0.1",
          port: 55442,
          database: "rowscope_demo",
          username: "postgres",
          sslMode: "disable",
          password: "",
        }),
      })
      .overrideProvider(ConnectionPoolManager)
      .useValue({
        getActivePrimaryPool: () => pool,
        getActiveDatabasePool: () => pool,
        getDatabasePool: async () => pool,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("inserts through POST, edits through PATCH, and deletes through DELETE", async () => {
    const email = `http-${Date.now()}@example.com`;
    const inserted = await server()
      .post(rowsPath())
      .send({ values: { email, tags: ["http"] } })
      .expect(201);

    expect(inserted.body.row.values).toMatchObject({
      email,
      email_lower: email,
      active: true,
      tags: ["http"],
    });
    expect(inserted.body.editing.editable).toBe(true);

    const id = String(inserted.body.row.values.id);
    const version = inserted.body.row.version as string;

    const updated = await server()
      .patch(rowsPath())
      .send({ primaryKey: { id }, changes: { nickname: "HTTP" }, expectedVersion: version })
      .expect(200);

    expect(updated.body.row.values.nickname).toBe("HTTP");

    await server()
      .patch(rowsPath())
      .send({ primaryKey: { id }, changes: { nickname: "stale" }, expectedVersion: version })
      .expect(409);

    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id }, expectedVersion: version })
      .expect(409);

    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id }, expectedVersion: updated.body.row.version })
      .expect(200);

    await server()
      .delete(rowsPath())
      .send({ primaryKey: { id }, expectedVersion: updated.body.row.version })
      .expect(404);
  });

  it("keeps read-only relations and unsafe payloads at 400", async () => {
    const viewPath = relationRowsPath(connectionId, "rowscope_demo", "public", "account_emails");

    await server()
      .post(viewPath)
      .send({ values: { email: "view@example.com" } })
      .expect(400);

    await server()
      .post(rowsPath())
      .send({ values: { email: "safe@example.com", email_lower: "manual" } })
      .expect(400);

    await server()
      .post(rowsPath())
      .send({ values: { 'email"; DROP TABLE accounts; --': "x" } })
      .expect(400);

    const stillThere = await pool.query("SELECT to_regclass('public.accounts') AS name");

    expect(stillThere.rows[0]?.name).toBe("accounts");
  });

  it("returns sanitized rows with versions and editing metadata", async () => {
    await server()
      .post(rowsPath())
      .send({ values: { email: `read-${Date.now()}@example.com` } })
      .expect(201);

    const response = await server().get(rowsPath()).expect(200);

    expect(response.body.editing).toMatchObject({
      editable: true,
      primaryKeyColumns: ["id"],
    });
    expect(response.body.rows[0].version).toMatch(/^\d+$/);
    expect(JSON.stringify(response.body)).not.toContain("postgres@");
  });
});
