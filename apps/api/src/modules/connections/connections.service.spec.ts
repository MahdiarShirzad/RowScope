import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConnectionAttemptError } from "./connection-errors.js";
import { ConnectionService } from "./connections.service.js";
import type { ConnectionTester } from "./connection-tester.js";
import {
  CredentialStoreUnavailableError,
  type CredentialStore,
} from "./credentials/credential-store.js";
import { ConnectionRepository } from "./metadata/connection-repository.js";
import { MetadataDatabase } from "./metadata/metadata-database.js";
import type { ConnectionPoolManager, ConnectionState } from "./pool-manager.js";
import type { ConnectionWriteInput } from "@rowscope/validators";

class MemoryCredentialStore implements CredentialStore {
  readonly entries = new Map<string, string>();
  failure: Error | null = null;

  async set(credentialId: string, password: string): Promise<void> {
    this.#failIfUnavailable();
    this.entries.set(credentialId, password);
  }

  async get(credentialId: string): Promise<string | null> {
    this.#failIfUnavailable();

    return this.entries.get(credentialId) ?? null;
  }

  async delete(credentialId: string): Promise<void> {
    this.#failIfUnavailable();
    this.entries.delete(credentialId);
  }

  async has(credentialId: string): Promise<boolean> {
    return this.entries.has(credentialId);
  }

  #failIfUnavailable(): void {
    if (this.failure) {
      throw this.failure;
    }
  }
}

class FakePoolManager {
  readonly states = new Map<string, ConnectionState>();
  lastConfig: Record<string, unknown> | undefined;

  connect = vi.fn(async (id: string, config: Record<string, unknown>): Promise<ConnectionState> => {
    this.lastConfig = config;
    this.states.set(id, { status: "connected" });

    return { status: "connected" };
  });

  disconnect = vi.fn(async (id: string): Promise<ConnectionState> => {
    this.states.delete(id);

    return { status: "disconnected" };
  });

  getState = (id: string): ConnectionState => this.states.get(id) ?? { status: "disconnected" };
}

const fieldsInput = (
  overrides: Partial<Extract<ConnectionWriteInput, { method: "fields" }>> = {},
) =>
  ({
    name: "Local Development",
    method: "fields",
    host: "127.0.0.1",
    port: 5432,
    database: "app",
    username: "postgres",
    password: "initial-secret",
    sslMode: "disable",
    ...overrides,
  }) satisfies ConnectionWriteInput;

const uriInput = (overrides: Partial<Extract<ConnectionWriteInput, { method: "uri" }>> = {}) =>
  ({
    name: "Cloud",
    method: "uri",
    uri: "postgresql://alice:cloud-secret@db.example.com:6432/analytics?sslmode=verify-full",
    ...overrides,
  }) satisfies ConnectionWriteInput;

describe("ConnectionService", () => {
  let directory: string;
  let database: MetadataDatabase;
  let repository: ConnectionRepository;
  let credentials: MemoryCredentialStore;
  let pools: FakePoolManager;
  let tester: { test: ReturnType<typeof vi.fn> };
  let service: ConnectionService;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "rowscope-service-"));
    database = new MetadataDatabase(directory);
    repository = new ConnectionRepository(database);
    credentials = new MemoryCredentialStore();
    pools = new FakePoolManager();
    tester = { test: vi.fn(async () => ({ success: true, message: "ok", latencyMs: 1 })) };

    service = new ConnectionService(
      repository,
      credentials,
      tester as unknown as ConnectionTester,
      pools as unknown as ConnectionPoolManager,
    );
  });

  afterEach(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  describe("create", () => {
    it("persists metadata and stores the password in the credential store", async () => {
      const summary = await service.create(fieldsInput());

      const record = repository.findById(summary.id);

      expect(record).toMatchObject({
        name: "Local Development",
        host: "127.0.0.1",
        port: 5432,
        database: "app",
        username: "postgres",
        sslMode: "disable",
      });
      expect(record?.credentialId).toBeTruthy();
      expect(credentials.entries.get(record?.credentialId as string)).toBe("initial-secret");
      expect(summary).toMatchObject({ hasPassword: true, status: "disconnected" });
      expect(JSON.stringify(summary)).not.toContain("initial-secret");
      expect(JSON.stringify(summary)).not.toContain("credentialId");
    });

    it("supports passwordless connections", async () => {
      const summary = await service.create(fieldsInput({ password: undefined }));

      expect(repository.findById(summary.id)?.credentialId).toBeNull();
      expect(summary.hasPassword).toBe(false);
      expect(credentials.entries.size).toBe(0);
    });

    it("parses URIs, stores the extracted password, and never stores the URI", async () => {
      const summary = await service.create(uriInput());

      const record = repository.findById(summary.id);

      expect(record).toMatchObject({
        name: "Cloud",
        host: "db.example.com",
        port: 6432,
        database: "analytics",
        username: "alice",
        sslMode: "verify-full",
      });
      expect(credentials.entries.get(record?.credentialId as string)).toBe("cloud-secret");

      const stored = JSON.stringify(repository.list());

      expect(stored).not.toContain("postgresql://");
      expect(stored).not.toContain("cloud-secret");
    });

    it("rejects duplicate names case-insensitively", async () => {
      await service.create(fieldsInput());

      await expect(
        service.create(fieldsInput({ name: "local development" })),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repository.list()).toHaveLength(1);
    });

    it("rejects malformed configuration and stores nothing", async () => {
      await expect(
        service.create(uriInput({ uri: "postgres://alice@localhost/app?sslmode=prefer" })),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.list()).toEqual([]);
      expect(credentials.entries.size).toBe(0);
    });

    it("fails with an actionable error when the credential store is unavailable", async () => {
      credentials.failure = new CredentialStoreUnavailableError();

      await expect(service.create(fieldsInput())).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(repository.list()).toEqual([]);
    });
  });

  describe("update", () => {
    it("preserves the stored password when the password field is omitted", async () => {
      const created = await service.create(fieldsInput());
      const credentialId = repository.findById(created.id)?.credentialId;

      const updated = await service.update(
        created.id,
        fieldsInput({ name: "Renamed", password: undefined }),
      );

      expect(updated).toMatchObject({ id: created.id, name: "Renamed", hasPassword: true });
      expect(repository.findById(created.id)?.credentialId).toBe(credentialId);
      expect(credentials.entries.get(credentialId as string)).toBe("initial-secret");
    });

    it("replaces the password when a new one is provided", async () => {
      const created = await service.create(fieldsInput());
      const credentialId = repository.findById(created.id)?.credentialId;

      await service.update(created.id, fieldsInput({ password: "replaced-secret" }));

      expect(repository.findById(created.id)?.credentialId).toBe(credentialId);
      expect(credentials.entries.get(credentialId as string)).toBe("replaced-secret");
    });

    it("adds a password to a previously passwordless connection", async () => {
      const created = await service.create(fieldsInput({ password: undefined }));

      const updated = await service.update(created.id, fieldsInput({ password: "new-secret" }));
      const credentialId = repository.findById(created.id)?.credentialId;

      expect(updated.hasPassword).toBe(true);
      expect(credentialId).toBeTruthy();
      expect(credentials.entries.get(credentialId as string)).toBe("new-secret");
    });

    it("disconnects a connected pool after configuration changes", async () => {
      const created = await service.create(fieldsInput());
      pools.states.set(created.id, { status: "connected" });

      const updated = await service.update(created.id, fieldsInput({ host: "db.example.com" }));

      expect(pools.disconnect).toHaveBeenCalledWith(created.id);
      expect(updated.status).toBe("disconnected");
    });

    it("rejects renaming onto another connection", async () => {
      await service.create(fieldsInput({ name: "One" }));
      const second = await service.create(fieldsInput({ name: "Two" }));

      await expect(service.update(second.id, fieldsInput({ name: "one" }))).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it("returns 404 for unknown connections", async () => {
      await expect(service.update(randomUUID(), fieldsInput())).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe("delete", () => {
    it("closes the pool and removes metadata and credential", async () => {
      const created = await service.create(fieldsInput());
      const credentialId = repository.findById(created.id)?.credentialId as string;

      await service.delete(created.id);

      expect(pools.disconnect).toHaveBeenCalledWith(created.id);
      expect(repository.findById(created.id)).toBeNull();
      expect(credentials.entries.has(credentialId)).toBe(false);
    });

    it("keeps metadata when the keyring cannot remove the credential", async () => {
      const created = await service.create(fieldsInput());
      credentials.failure = new CredentialStoreUnavailableError();

      await expect(service.delete(created.id)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(repository.findById(created.id)).not.toBeNull();
    });
  });

  describe("test", () => {
    it("tests without saving or connecting", async () => {
      await service.test({
        method: "fields",
        host: "127.0.0.1",
        port: 5432,
        database: "app",
        username: "postgres",
        password: "secret",
        sslMode: "disable",
      });

      expect(tester.test).toHaveBeenCalledOnce();
      expect(repository.list()).toEqual([]);
      expect(pools.connect).not.toHaveBeenCalled();
    });

    it("rejects malformed URIs", async () => {
      await expect(service.test({ method: "uri", uri: "not-a-uri" })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe("lifecycle", () => {
    it("connects with the stored password from the credential store", async () => {
      const created = await service.create(fieldsInput());

      const response = await service.connect(created.id);

      expect(response).toEqual({ id: created.id, status: "connected" });
      expect(pools.lastConfig).toMatchObject({
        host: "127.0.0.1",
        port: 5432,
        database: "app",
        username: "postgres",
        password: "initial-secret",
        sslMode: "disable",
      });
    });

    it("reports a missing stored password instead of connecting silently", async () => {
      const created = await service.create(fieldsInput());
      credentials.entries.clear();

      await expect(service.connect(created.id)).rejects.toBeInstanceOf(ConflictException);
      expect(pools.connect).not.toHaveBeenCalled();
    });

    it("exposes runtime configuration only for active connections", async () => {
      const created = await service.create(fieldsInput());

      await expect(service.requireActiveConfig(created.id)).rejects.toBeInstanceOf(
        ConflictException,
      );

      pools.states.set(created.id, { status: "connected" });

      await expect(service.requireActiveConfig(created.id)).resolves.toMatchObject({
        host: "127.0.0.1",
        database: "app",
        password: "initial-secret",
      });
    });

    it("returns 404 when runtime configuration is requested for an unknown connection", async () => {
      await expect(service.requireActiveConfig(randomUUID())).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("maps pool failures to a sanitized 502 response", async () => {
      const created = await service.create(fieldsInput());
      pools.connect.mockRejectedValueOnce(new ConnectionAttemptError("Connection refused."));

      await expect(service.connect(created.id)).rejects.toBeInstanceOf(BadGatewayException);
    });

    it("disconnects and reports status for saved connections", async () => {
      const created = await service.create(fieldsInput());
      pools.states.set(created.id, { status: "connected" });

      expect(service.status(created.id)).toEqual({ id: created.id, status: "connected" });
      expect(await service.disconnect(created.id)).toEqual({
        id: created.id,
        status: "disconnected",
      });
      expect(service.status(created.id)).toEqual({ id: created.id, status: "disconnected" });
    });

    it("returns 404 for unknown connection ids", async () => {
      const id = randomUUID();

      await expect(service.connect(id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.disconnect(id)).rejects.toBeInstanceOf(NotFoundException);
      expect(() => service.status(id)).toThrow(NotFoundException);
      await expect(service.delete(id)).rejects.toBeInstanceOf(NotFoundException);
    });

    it("reports status and errors from the pool manager", async () => {
      const created = await service.create(fieldsInput());
      pools.states.set(created.id, { status: "error", lastError: "Connection refused." });

      const summaries = await service.list();

      expect(summaries[0]).toMatchObject({
        id: created.id,
        status: "error",
        lastError: "Connection refused.",
      });
    });
  });
});
