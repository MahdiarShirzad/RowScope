import { Inject, Injectable } from "@nestjs/common";
import type { SqlHistoryEntry, SqlHistoryStatus } from "@rowscope/shared-types";

import { MetadataDatabase } from "../connections/metadata/metadata-database.js";

interface QueryHistoryRow {
  id: string;
  connection_id: string;
  connection_name: string;
  database_name: string;
  sql_text: string;
  status: string;
  duration_ms: number;
  row_count: number;
  error_message: string | null;
  created_at: string;
}

function toEntry(row: QueryHistoryRow): SqlHistoryEntry {
  return {
    id: row.id,
    connectionId: row.connection_id,
    connectionName: row.connection_name,
    database: row.database_name,
    sql: row.sql_text,
    status: row.status as SqlHistoryStatus,
    durationMs: row.duration_ms,
    rowCount: row.row_count,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}

function escapeLike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Query history lives beside connection metadata in the local SQLite store.
 * It stores the user's SQL and a connection-name snapshot, never credentials,
 * hosts, or driver errors.
 */
@Injectable()
export class QueryHistoryRepository {
  constructor(@Inject(MetadataDatabase) private readonly database: MetadataDatabase) {}

  insert(entry: SqlHistoryEntry): void {
    this.database.connection
      .prepare(
        `INSERT INTO query_history (
          id, connection_id, connection_name, database_name, sql_text,
          status, duration_ms, row_count, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.connectionId,
        entry.connectionName,
        entry.database,
        entry.sql,
        entry.status,
        entry.durationMs,
        entry.rowCount,
        entry.errorMessage,
        entry.createdAt,
      );
  }

  list(options: {
    connectionId: string;
    database?: string;
    search?: string;
    limit: number;
  }): SqlHistoryEntry[] {
    const conditions = ["connection_id = ?"];
    const values: unknown[] = [options.connectionId];

    if (options.database) {
      conditions.push("database_name = ?");
      values.push(options.database);
    }

    if (options.search) {
      conditions.push("sql_text LIKE ? ESCAPE '\\'");
      values.push(`%${escapeLike(options.search)}%`);
    }

    values.push(options.limit);

    const rows = this.database.connection
      .prepare(
        `SELECT
          id, connection_id, connection_name, database_name, sql_text,
          status, duration_ms, row_count, error_message, created_at
        FROM query_history
        WHERE ${conditions.join(" AND ")}
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
      )
      .all(...values) as QueryHistoryRow[];

    return rows.map(toEntry);
  }

  clear(options: { connectionId: string; database?: string }): number {
    const result = options.database
      ? this.database.connection
          .prepare("DELETE FROM query_history WHERE connection_id = ? AND database_name = ?")
          .run(options.connectionId, options.database)
      : this.database.connection
          .prepare("DELETE FROM query_history WHERE connection_id = ?")
          .run(options.connectionId);

    return result.changes;
  }
}
