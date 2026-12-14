import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import Database from "better-sqlite3";

/**
 * Schema migrations are append-only. Each entry is applied exactly once and
 * recorded in SQLite's `user_version`, so upgrading RowScope never destroys
 * saved connection metadata.
 */
const MIGRATIONS: readonly { version: number; up: string }[] = [
  {
    version: 1,
    up: `
      CREATE TABLE connections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        host TEXT NOT NULL,
        port INTEGER NOT NULL,
        database_name TEXT NOT NULL,
        username TEXT NOT NULL,
        ssl_mode TEXT NOT NULL,
        credential_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX connections_name_idx ON connections (name COLLATE NOCASE);
    `,
  },
  {
    version: 2,
    up: `
      CREATE TABLE query_history (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL,
        connection_name TEXT NOT NULL,
        database_name TEXT NOT NULL,
        sql_text TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        error_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX query_history_context_idx
        ON query_history (connection_id, database_name, created_at DESC);
    `,
  },
  {
    version: 3,
    up: `
      CREATE TABLE saved_visual_queries (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL,
        database_name TEXT NOT NULL,
        name TEXT NOT NULL,
        definition_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX saved_visual_queries_name_idx
        ON saved_visual_queries (connection_id, database_name, name COLLATE NOCASE);

      CREATE INDEX saved_visual_queries_context_idx
        ON saved_visual_queries (connection_id, database_name, updated_at DESC);
    `,
  },
];

const DATABASE_FILE_NAME = "rowscope.sqlite";

/**
 * Owns the local SQLite database that stores non-sensitive connection
 * metadata. Secrets never belong in this database.
 */
export class MetadataDatabase {
  readonly #database: Database.Database;

  constructor(dataDirectory: string) {
    const directory = resolve(dataDirectory);
    mkdirSync(directory, { recursive: true });

    this.#database = new Database(join(directory, DATABASE_FILE_NAME));
    this.#database.pragma("journal_mode = WAL");
    this.#database.pragma("foreign_keys = ON");
    this.#database.pragma("busy_timeout = 5000");

    this.#migrate();
  }

  get connection(): Database.Database {
    return this.#database;
  }

  close(): void {
    if (this.#database.open) {
      this.#database.close();
    }
  }

  #migrate(): void {
    const appliedVersion = this.#database.pragma("user_version", { simple: true }) as number;

    for (const migration of MIGRATIONS) {
      if (migration.version <= appliedVersion) {
        continue;
      }

      this.#database.transaction(() => {
        this.#database.exec(migration.up);
        this.#database.pragma(`user_version = ${migration.version}`);
      })();
    }
  }
}
