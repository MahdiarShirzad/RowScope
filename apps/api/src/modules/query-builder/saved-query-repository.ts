import { Inject, Injectable } from "@nestjs/common";
import type { SavedVisualQuery } from "@rowscope/shared-types";
import { visualQueryDefinitionSchema } from "@rowscope/validators";

import { MetadataDatabase } from "../connections/metadata/metadata-database.js";

interface SavedQueryRow {
  id: string;
  connection_id: string;
  database_name: string;
  name: string;
  definition_json: string;
  created_at: string;
  updated_at: string;
}

function parseDefinition(json: string): SavedVisualQuery["definition"] {
  let value: unknown;

  try {
    value = JSON.parse(json);
  } catch {
    throw new Error("A saved query has an unreadable definition.");
  }

  const parsed = visualQueryDefinitionSchema.safeParse(value);

  if (!parsed.success) {
    throw new Error("A saved query has an invalid definition.");
  }

  return parsed.data;
}

function toSavedQuery(row: SavedQueryRow): SavedVisualQuery {
  return {
    id: row.id,
    connectionId: row.connection_id,
    database: row.database_name,
    name: row.name,
    definition: parseDefinition(row.definition_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_COLUMNS = `
  id, connection_id, database_name, name, definition_json, created_at, updated_at
`;

/**
 * Saved visual queries live beside connections and history in the local SQLite
 * store. They hold table references, canvas positions, and filter values, but
 * never connection credentials or SQL text.
 */
@Injectable()
export class SavedQueryRepository {
  constructor(@Inject(MetadataDatabase) private readonly database: MetadataDatabase) {}

  list(options: { connectionId: string; database?: string }): SavedVisualQuery[] {
    const rows = options.database
      ? (this.database.connection
          .prepare(
            `SELECT ${SELECT_COLUMNS}
             FROM saved_visual_queries
             WHERE connection_id = ? AND database_name = ?
             ORDER BY updated_at DESC, rowid DESC`,
          )
          .all(options.connectionId, options.database) as SavedQueryRow[])
      : (this.database.connection
          .prepare(
            `SELECT ${SELECT_COLUMNS}
             FROM saved_visual_queries
             WHERE connection_id = ?
             ORDER BY updated_at DESC, rowid DESC`,
          )
          .all(options.connectionId) as SavedQueryRow[]);

    return rows.map(toSavedQuery);
  }

  find(id: string): SavedVisualQuery | null {
    const row = this.database.connection
      .prepare(`SELECT ${SELECT_COLUMNS} FROM saved_visual_queries WHERE id = ?`)
      .get(id) as SavedQueryRow | undefined;

    return row ? toSavedQuery(row) : null;
  }

  insert(query: SavedVisualQuery): SavedVisualQuery {
    this.database.connection
      .prepare(
        `INSERT INTO saved_visual_queries (
          id, connection_id, database_name, name, definition_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        query.id,
        query.connectionId,
        query.database,
        query.name,
        JSON.stringify(query.definition),
        query.createdAt,
        query.updatedAt,
      );

    return query;
  }

  update(
    id: string,
    fields: { name: string; definition: SavedVisualQuery["definition"]; updatedAt: string },
  ): boolean {
    const result = this.database.connection
      .prepare(
        `UPDATE saved_visual_queries
         SET name = ?, definition_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(fields.name, JSON.stringify(fields.definition), fields.updatedAt, id);

    return result.changes > 0;
  }

  delete(id: string): boolean {
    const result = this.database.connection
      .prepare("DELETE FROM saved_visual_queries WHERE id = ?")
      .run(id);

    return result.changes > 0;
  }
}
