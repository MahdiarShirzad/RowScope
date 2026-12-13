import type { ConnectionSslMode } from "@rowscope/shared-types";
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";

import { MetadataDatabase } from "./metadata-database.js";

/**
 * Non-sensitive connection metadata as persisted locally. Passwords are stored
 * in the OS credential store and referenced by an opaque credential id.
 */
export interface ConnectionRecord {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: ConnectionSslMode;
  credentialId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ConnectionRow {
  id: string;
  name: string;
  host: string;
  port: number;
  database_name: string;
  username: string;
  ssl_mode: string;
  credential_id: string | null;
  created_at: string;
  updated_at: string;
}

const SELECT_COLUMNS = `
  id,
  name,
  host,
  port,
  database_name,
  username,
  ssl_mode,
  credential_id,
  created_at,
  updated_at
`;

function toRecord(row: ConnectionRow): ConnectionRecord {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    database: row.database_name,
    username: row.username,
    sslMode: row.ssl_mode as ConnectionSslMode,
    credentialId: row.credential_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("SQLITE_CONSTRAINT")
  );
}

@Injectable()
export class ConnectionRepository implements OnModuleDestroy {
  constructor(@Inject(MetadataDatabase) private readonly database: MetadataDatabase) {}

  list(): ConnectionRecord[] {
    const rows = this.database.connection
      .prepare(`SELECT ${SELECT_COLUMNS} FROM connections ORDER BY name COLLATE NOCASE ASC`)
      .all() as ConnectionRow[];

    return rows.map(toRecord);
  }

  findById(id: string): ConnectionRecord | null {
    const row = this.database.connection
      .prepare(`SELECT ${SELECT_COLUMNS} FROM connections WHERE id = ?`)
      .get(id) as ConnectionRow | undefined;

    return row ? toRecord(row) : null;
  }

  findByName(name: string): ConnectionRecord | null {
    const row = this.database.connection
      .prepare(`SELECT ${SELECT_COLUMNS} FROM connections WHERE name = ? COLLATE NOCASE`)
      .get(name) as ConnectionRow | undefined;

    return row ? toRecord(row) : null;
  }

  insert(record: ConnectionRecord): ConnectionRecord {
    this.database.connection
      .prepare(
        `INSERT INTO connections (
          id, name, host, port, database_name, username, ssl_mode,
          credential_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.name,
        record.host,
        record.port,
        record.database,
        record.username,
        record.sslMode,
        record.credentialId,
        record.createdAt,
        record.updatedAt,
      );

    return record;
  }

  update(record: ConnectionRecord): ConnectionRecord {
    this.database.connection
      .prepare(
        `UPDATE connections SET
          name = ?,
          host = ?,
          port = ?,
          database_name = ?,
          username = ?,
          ssl_mode = ?,
          credential_id = ?,
          updated_at = ?
        WHERE id = ?`,
      )
      .run(
        record.name,
        record.host,
        record.port,
        record.database,
        record.username,
        record.sslMode,
        record.credentialId,
        record.updatedAt,
        record.id,
      );

    return record;
  }

  delete(id: string): boolean {
    const result = this.database.connection.prepare("DELETE FROM connections WHERE id = ?").run(id);

    return result.changes > 0;
  }

  onModuleDestroy(): void {
    this.database.close();
  }
}
