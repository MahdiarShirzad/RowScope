import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SavedVisualQuery, VisualQueryDefinition } from "@rowscope/shared-types";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MetadataDatabase } from "../connections/metadata/metadata-database.js";
import { SavedQueryRepository } from "./saved-query-repository.js";

const connectionId = "11111111-1111-4111-8111-111111111111";
const sourceId = "22222222-2222-4222-8222-222222222222";

function definition(limit: number | null = null): VisualQueryDefinition {
  return {
    version: 1,
    sources: [
      {
        id: sourceId,
        schema: "public",
        relation: "customers",
        alias: null,
        position: { x: 12, y: 34 },
      },
    ],
    select: [
      {
        kind: "column",
        id: "33333333-3333-4333-8333-333333333333",
        column: { sourceId, column: "id" },
        alias: null,
      },
    ],
    joins: [],
    where: {
      kind: "group",
      id: "44444444-4444-4444-8444-444444444444",
      combinator: "and",
      children: [],
    },
    groupBy: [],
    having: [],
    orderBy: [],
    limit,
    offset: null,
  };
}

function query(overrides: Partial<SavedVisualQuery> = {}): SavedVisualQuery {
  return {
    id: "55555555-5555-4555-8555-555555555555",
    connectionId,
    database: "app",
    name: "Customers",
    definition: definition(),
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("SavedQueryRepository", () => {
  let directory: string;
  let database: MetadataDatabase;
  let repository: SavedQueryRepository;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "rowscope-saved-queries-"));
    database = new MetadataDatabase(directory);
    repository = new SavedQueryRepository(database);
  });

  afterAll(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  beforeEach(() => {
    database.connection.prepare("DELETE FROM saved_visual_queries").run();
  });

  it("stores and restores the full definition including canvas positions", () => {
    const saved = repository.insert(query());
    const found = repository.find(saved.id);

    expect(found).toEqual(saved);
    expect(found?.definition.sources[0]?.position).toEqual({ x: 12, y: 34 });
    expect(found?.definition.version).toBe(1);
  });

  it("lists queries by connection and database", () => {
    repository.insert(query());
    repository.insert(
      query({
        id: "66666666-6666-4666-8666-666666666666",
        name: "Other database",
        database: "analytics",
      }),
    );

    expect(repository.list({ connectionId })).toHaveLength(2);
    expect(repository.list({ connectionId, database: "app" })).toHaveLength(1);
    expect(repository.list({ connectionId: "77777777-7777-4777-8777-777777777777" })).toHaveLength(
      0,
    );
  });

  it("updates the name and definition", () => {
    repository.insert(query());

    expect(
      repository.update(query().id, {
        name: "Renamed",
        definition: definition(25),
        updatedAt: "2026-01-02T00:00:00.000Z",
      }),
    ).toBe(true);

    const found = repository.find(query().id);

    expect(found).toMatchObject({
      name: "Renamed",
      updatedAt: "2026-01-02T00:00:00.000Z",
      definition: { limit: 25 },
    });
  });

  it("deletes a saved query", () => {
    repository.insert(query());

    expect(repository.delete(query().id)).toBe(true);
    expect(repository.find(query().id)).toBeNull();
    expect(repository.delete(query().id)).toBe(false);
  });

  it("enforces a case-insensitive unique name per database", () => {
    repository.insert(query());

    expect(() =>
      repository.insert(
        query({
          id: "88888888-8888-4888-8888-888888888888",
          name: "customers",
        }),
      ),
    ).toThrow(/UNIQUE/);

    expect(() =>
      repository.insert(
        query({
          id: "99999999-9999-4999-8999-999999999999",
          database: "analytics",
          name: "customers",
        }),
      ),
    ).not.toThrow();
  });

  it("stores no credential columns or values", () => {
    repository.insert(query());

    const columns = database.connection
      .prepare("PRAGMA table_info(saved_visual_queries)")
      .all() as Array<{ name: string }>;
    const row = database.connection.prepare("SELECT * FROM saved_visual_queries").get() as Record<
      string,
      unknown
    >;

    expect(columns.map((entry) => entry.name)).not.toContain("password");
    expect(columns.map((entry) => entry.name)).not.toContain("credential_id");
    expect(JSON.stringify(row)).not.toMatch(/password|credential/i);
  });

  it("rejects a corrupted stored definition instead of executing it", () => {
    database.connection
      .prepare(
        `INSERT INTO saved_visual_queries (
          id, connection_id, database_name, name, definition_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        connectionId,
        "app",
        "Broken",
        '{"version":1,"sources":[]}',
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );

    expect(() => repository.find("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).toThrow(
      /invalid definition/,
    );
  });
});
