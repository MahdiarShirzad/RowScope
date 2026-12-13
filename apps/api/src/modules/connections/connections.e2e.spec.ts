import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { API_ROUTES, connectionPath } from "@rowscope/shared-types";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppModule } from "../../app.module.js";
import { ConnectionAttemptError } from "./connection-errors.js";
import { ConnectionTester } from "./connection-tester.js";
import { CREDENTIAL_STORE, type CredentialStore } from "./credentials/credential-store.js";
import { ConnectionPoolManager, type ConnectionState } from "./pool-manager.js";

vi.mock("@napi-rs/keyring", () => ({
  AsyncEntry: class {
    async setPassword(): Promise<void> {}
    async getPassword(): Promise<null> {
      return null;
    }
    async deletePassword(): Promise<boolean> {
      return false;
    }
  },
}));

class MemoryCredentialStore implements CredentialStore {
  readonly entries = new Map<string, string>();

  async set(credentialId: string, password: string): Promise<void> {
    this.entries.set(credentialId, password);
  }

  async get(credentialId: string): Promise<string | null> {
    return this.entries.get(credentialId) ?? null;
  }

  async delete(credentialId: string): Promise<void> {
    this.entries.delete(credentialId);
  }

  async has(credentialId: string): Promise<boolean> {
    return this.entries.has(credentialId);
  }
}

class FakePoolManager {
  readonly states = new Map<string, ConnectionState>();
  readonly connect = vi.fn(async (id: string): Promise<ConnectionState> => {
    this.states.set(id, { status: "connected" });

    return { status: "connected" };
  });
  readonly disconnect = vi.fn(async (id: string): Promise<ConnectionState> => {
    this.states.delete(id);

    return { status: "disconnected" };
  });
  readonly getState = (id: string): ConnectionState => this.states.get(id) ?? { status: "disconnected" };
  readonly closeAll = vi.fn(async (): Promise<void> => undefined);
  readonly onModuleDestroy = vi.fn(async (): Promise<void> => undefined);
}

const createPayload = (overrides: Record<string, unknown> = {}) => ({
  name: "Local Development",
  method: "fields",
  host: "127.0.0.1",
  port: 5432,
  database: "app",
  username: "postgres",
  password: "api-secret",
  sslMode: "disable",
  ...overrides,
});

describe("connection management API (e2e)", () => {
  let app: INestApplication;
  let dataDirectory: string;
  let credentials: MemoryCredentialStore;
  let pools: FakePoolManager;
  let tester: { test: ReturnType<typeof vi.fn> };

  const server = () => request(app.getHttpServer());

  beforeAll(async () => {
    dataDirectory = mkdtempSync(join(tmpdir(), "rowscope-e2e-"));
    process.env.ROWSCOPE_DATA_DIR = dataDirectory;

    credentials = new MemoryCredentialStore();
    pools = new FakePoolManager();
    tester = {
      test: vi.fn(async () => ({
        success: true,
        message: "Connection established successfully.",
        latencyMs: 3,
        serverVersion: "16.2",
      })),
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CREDENTIAL_STORE)
      .useValue(credentials)
      .overrideProvider(ConnectionTester)
      .useValue(tester)
      .overrideProvider(ConnectionPoolManager)
      .useValue(pools)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.ROWSCOPE_DATA_DIR;
    rmSync(dataDirectory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    pools.states.clear();
    credentials.entries.clear();

    const existing = await server().get(API_ROUTES.connections);

    for (const connection of existing.body as { id: string }[]) {
      await server().delete(connectionPath(connection.id)).expect(204);
    }
  });

  async function createConnection(overrides: Record<string, unknown> = {}) {
    const response = await server()
      .post(API_ROUTES.connections)
      .send(createPayload(overrides))
      .expect(201);

    return response.body as { id: string; [key: string]: unknown };
  }

  it("creates a saved connection without exposing secrets", async () => {
    const response = await server()
      .post(API_ROUTES.connections)
      .send(createPayload())
      .expect(201);

    expect(response.body).toMatchObject({
      name: "Local Development",
      host: "127.0.0.1",
      port: 5432,
      database: "app",
      username: "postgres",
      sslMode: "disable",
      hasPassword: true,
      status: "disconnected",
    });
    expect(response.body).not.toHaveProperty("password");
    expect(response.body).not.toHaveProperty("credentialId");
    expect(response.body).not.toHaveProperty("uri");
    expect(JSON.stringify(response.body)).not.toContain("api-secret");
    expect(credentials.entries.size).toBe(1);
  });

  it("lists saved connections with real backend state only", async () => {
    const created = await createConnection();

    const response = await server().get(API_ROUTES.connections).expect(200);

    expect(response.body).toHaveLength(1);
    expect(response.body[0]).toMatchObject({ id: created.id, status: "disconnected" });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("tests a connection without saving or connecting it", async () => {
    const response = await server()
      .post(API_ROUTES.connectionTest)
      .send({
        method: "fields",
        host: "127.0.0.1",
        port: 5432,
        database: "app",
        username: "postgres",
        password: "api-secret",
        sslMode: "disable",
      })
      .expect(200);

    expect(response.body).toMatchObject({ success: true, serverVersion: "16.2" });
    expect(tester.test).toHaveBeenCalledOnce();
    expect(pools.connect).not.toHaveBeenCalled();

    const list = await server().get(API_ROUTES.connections).expect(200);

    expect(list.body).toEqual([]);
  });

  it("parses URI configuration and does not echo the URI", async () => {
    const response = await server()
      .post(API_ROUTES.connections)
      .send({
        name: "Cloud",
        method: "uri",
        uri: "postgresql://alice:cloud-secret@db.example.com:6432/analytics?sslmode=verify-full",
      })
      .expect(201);

    expect(response.body).toMatchObject({
      name: "Cloud",
      host: "db.example.com",
      port: 6432,
      database: "analytics",
      username: "alice",
      sslMode: "verify-full",
      hasPassword: true,
    });
    expect(JSON.stringify(response.body)).not.toContain("cloud-secret");
    expect(JSON.stringify(response.body)).not.toContain("postgresql://");
  });

  it("connects, reports status, and disconnects a saved connection", async () => {
    const created = await createConnection();

    await server().post(connectionPath(created.id, "connect")).expect(200);

    expect(pools.connect).toHaveBeenCalledWith(
      created.id,
      expect.objectContaining({ password: "api-secret" }),
    );

    const status = await server().get(connectionPath(created.id, "status")).expect(200);

    expect(status.body).toEqual({ id: created.id, status: "connected" });

    const disconnected = await server()
      .post(connectionPath(created.id, "disconnect"))
      .expect(200);

    expect(disconnected.body).toEqual({ id: created.id, status: "disconnected" });
  });

  it("returns a sanitized 502 when PostgreSQL rejects the connection", async () => {
    const created = await createConnection();
    pools.connect.mockRejectedValueOnce(
      new ConnectionAttemptError("Authentication failed. Check the username and password."),
    );

    const response = await server().post(connectionPath(created.id, "connect")).expect(502);

    expect(response.body).toMatchObject({ statusCode: 502, error: "Bad Gateway" });
    expect(response.body.message).toContain("Authentication failed");
    expect(JSON.stringify(response.body)).not.toContain("api-secret");
  });

  it("preserves the password when updating without a new one", async () => {
    const created = await createConnection();
    const credentialId = [...credentials.entries.keys()][0] as string;

    const response = await server()
      .put(connectionPath(created.id))
      .send(createPayload({ name: "Renamed", host: "db.example.com", password: undefined }))
      .expect(200);

    expect(response.body).toMatchObject({ name: "Renamed", host: "db.example.com", hasPassword: true });
    expect(credentials.entries.get(credentialId)).toBe("api-secret");
    expect(pools.disconnect).toHaveBeenCalledWith(created.id);
  });

  it("replaces the password when explicitly provided", async () => {
    const created = await createConnection();
    const credentialId = [...credentials.entries.keys()][0] as string;

    await server()
      .put(connectionPath(created.id))
      .send(createPayload({ password: "replacement" }))
      .expect(200);

    expect(credentials.entries.get(credentialId)).toBe("replacement");
  });

  it("deletes the saved connection and its credential", async () => {
    const created = await createConnection();

    await server().delete(connectionPath(created.id)).expect(204);

    expect(credentials.entries.size).toBe(0);
    expect(pools.disconnect).toHaveBeenCalledWith(created.id);

    const list = await server().get(API_ROUTES.connections).expect(200);

    expect(list.body).toEqual([]);
  });

  it("validates request bodies on the backend", async () => {
    const response = await server()
      .post(API_ROUTES.connections)
      .send(createPayload({ host: "", port: 70_000 }))
      .expect(400);

    expect(response.body).toMatchObject({ statusCode: 400, path: "/api/connections" });
    expect(Array.isArray(response.body.message)).toBe(true);
    expect(response.body.timestamp).toEqual(expect.any(String));
  });

  it("rejects unknown fields and unsupported URI parameters", async () => {
    await server()
      .post(API_ROUTES.connections)
      .send(createPayload({ credentialId: "attacker-controlled" }))
      .expect(400);

    const response = await server()
      .post(API_ROUTES.connectionTest)
      .send({ method: "uri", uri: "postgres://alice@localhost/app?sslmode=prefer" })
      .expect(400);

    expect(response.body.message).toContain("not supported");
  });

  it("rejects duplicate connection names", async () => {
    await createConnection();

    const response = await server()
      .post(API_ROUTES.connections)
      .send(createPayload({ name: "local development" }))
      .expect(409);

    expect(response.body).toMatchObject({ statusCode: 409, error: "Conflict" });
  });

  it("handles missing and invalid connection ids", async () => {
    await server().get(connectionPath(randomUUID(), "status")).expect(404);
    await server().get(connectionPath("not-a-uuid", "status")).expect(400);
    await server().post(connectionPath(randomUUID(), "connect")).expect(404);
    await server().delete(connectionPath(randomUUID())).expect(404);
  });
});
