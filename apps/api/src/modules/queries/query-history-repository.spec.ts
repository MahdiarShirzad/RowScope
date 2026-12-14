import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SqlHistoryEntry } from "@rowscope/shared-types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MetadataDatabase } from "../connections/metadata/metadata-database.js";
import { QueryHistoryRepository } from "./query-history-repository.js";

const connectionId = "11111111-1111-4111-8111-111111111111";

function entry(overrides: Partial<SqlHistoryEntry> = {}): SqlHistoryEntry {
  return {
    id: crypto.randomUUID(),
    connectionId,
    connectionName: "Local",
    database: "app",
    sql: "SELECT 1",
    status: "success",
    durationMs: 4,
    rowCount: 1,
    errorMessage: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("QueryHistoryRepository", () => {
  let directory: string;
  let database: MetadataDatabase;
  let repository: QueryHistoryRepository;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "rowscope-history-"));
    database = new MetadataDatabase(directory);
    repository = new QueryHistoryRepository(database);
  });

  afterEach(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("stores and lists newest first with context and safe fields", () => {
    repository.insert(entry({ sql: "SELECT 1", createdAt: "2026-01-01T00:00:00.000Z" }));
    repository.insert(
      entry({
        sql: "INSERT INTO users VALUES ('secret')",
        database: "other",
        status: "error",
        errorMessage: "The statement violates a unique constraint.",
        createdAt: "2026-01-02T00:00:00.000Z",
      }),
    );

    const all = repository.list({ connectionId, limit: 10 });

    expect(all).toHaveLength(2);
    expect(all[0]?.database).toBe("other");
    expect(all[0]?.status).toBe("error");
    expect(JSON.stringify(all)).not.toContain("password");
  });

  it("filters by database and searches SQL literally", () => {
    repository.insert(entry({ database: "app", sql: "SELECT * FROM users" }));
    repository.insert(entry({ database: "other", sql: "SELECT * FROM orders" }));

    expect(repository.list({ connectionId, database: "app", limit: 10 })).toHaveLength(1);
    expect(repository.list({ connectionId, search: "orders", limit: 10 })).toHaveLength(1);
    expect(repository.list({ connectionId, search: "%", limit: 10 })).toHaveLength(0);
    expect(repository.list({ connectionId, search: "_", limit: 10 })).toHaveLength(0);
  });

  it("clears one database or the whole connection", () => {
    repository.insert(entry({ database: "app" }));
    repository.insert(entry({ database: "other" }));

    expect(repository.clear({ connectionId, database: "app" })).toBe(1);
    expect(repository.list({ connectionId, limit: 10 })).toHaveLength(1);
    expect(repository.clear({ connectionId })).toBe(1);
    expect(repository.list({ connectionId, limit: 10 })).toHaveLength(0);
  });

  it("applies the newest migration without losing connection metadata", () => {
    const version = database.connection.pragma("user_version", { simple: true });

    expect(version).toBe(3);
    expect(
      database.connection
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'connections'")
        .get(),
    ).toBeDefined();
  });
});
