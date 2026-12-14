import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ConnectionRepository,
  isUniqueConstraintError,
  type ConnectionRecord,
} from "./connection-repository.js";
import { MetadataDatabase } from "./metadata-database.js";

function buildRecord(overrides: Partial<ConnectionRecord> = {}): ConnectionRecord {
  return {
    id: "1a6f9f34-8a4e-4f2a-9d6b-7c3b9f0f1a2b",
    name: "Local Development",
    host: "127.0.0.1",
    port: 5432,
    database: "app",
    username: "postgres",
    sslMode: "disable",
    credentialId: "b6b7c2c0-8f0e-4b4f-a1a1-2c2d3e4f5a6b",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("ConnectionRepository", () => {
  let directory: string;
  let database: MetadataDatabase;
  let repository: ConnectionRepository;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "rowscope-repository-"));
    database = new MetadataDatabase(directory);
    repository = new ConnectionRepository(database);
  });

  afterEach(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("creates the metadata database and migration version", () => {
    expect(readdirSync(directory)).toContain("rowscope.sqlite");
    expect(database.connection.pragma("user_version", { simple: true })).toBe(3);
    expect(repository.list()).toEqual([]);
  });

  it("inserts, reads, and lists connections", () => {
    repository.insert(buildRecord());

    expect(repository.findById(buildRecord().id)).toEqual(buildRecord());
    expect(repository.list()).toHaveLength(1);
  });

  it("orders connections by name, case-insensitively", () => {
    repository.insert(buildRecord({ id: randomUUID(), name: "zeta" }));
    repository.insert(buildRecord({ id: randomUUID(), name: "Alpha" }));

    expect(repository.list().map((record) => record.name)).toEqual(["Alpha", "zeta"]);
  });

  it("enforces unique connection names regardless of case", () => {
    repository.insert(buildRecord());

    expect(() =>
      repository.insert(buildRecord({ id: randomUUID(), name: "local development" })),
    ).toThrow();

    try {
      repository.insert(buildRecord({ id: randomUUID(), name: "LOCAL DEVELOPMENT" }));
    } catch (error) {
      expect(isUniqueConstraintError(error)).toBe(true);
    }
  });

  it("updates metadata without touching other columns", () => {
    repository.insert(buildRecord());

    repository.update({
      ...buildRecord(),
      name: "Renamed",
      host: "db.example.com",
      port: 6543,
      sslMode: "require",
      updatedAt: "2026-02-01T00:00:00.000Z",
    });

    const updated = repository.findById(buildRecord().id);

    expect(updated).toMatchObject({
      name: "Renamed",
      host: "db.example.com",
      port: 6543,
      sslMode: "require",
      credentialId: buildRecord().credentialId,
      createdAt: buildRecord().createdAt,
      updatedAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("deletes connections", () => {
    repository.insert(buildRecord());

    expect(repository.delete(buildRecord().id)).toBe(true);
    expect(repository.findById(buildRecord().id)).toBeNull();
    expect(repository.delete(buildRecord().id)).toBe(false);
  });

  it("persists metadata across database reopens", () => {
    repository.insert(buildRecord());
    database.close();

    const reopened = new MetadataDatabase(directory);
    const reopenedRepository = new ConnectionRepository(reopened);

    expect(reopenedRepository.findById(buildRecord().id)).toEqual(buildRecord());
    reopened.close();
  });

  it("supports connections without stored passwords", () => {
    repository.insert(buildRecord({ credentialId: null }));

    expect(repository.findById(buildRecord().id)?.credentialId).toBeNull();
  });

  it("does not store raw URIs or password columns", () => {
    repository.insert(buildRecord());

    const columns = database.connection
      .prepare("PRAGMA table_info(connections)")
      .all()
      .map((column) => (column as { name: string }).name);

    expect(columns).not.toContain("password");
    expect(columns).not.toContain("uri");
  });
});
