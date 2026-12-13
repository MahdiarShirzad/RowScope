import type { DataEditingInfo, RelationColumn, RelationKind } from "@rowscope/shared-types";
import { columnCategory } from "@rowscope/shared-types";

import {
  quoteIdentifier,
  quoteRelation,
  ROW_VERSION_SELECT,
  selectExpression,
  SqlParameters,
} from "./sql.js";

const WRITE_UNSUPPORTED_CATEGORIES = new Set(["binary", "range", "other"]);

/** Arrays are writable only when their element type has a text representation. */
const WRITABLE_ARRAY_TYPES = new Set([
  "_text",
  "_varchar",
  "_bpchar",
  "_name",
  "_int2",
  "_int4",
  "_int8",
  "_numeric",
  "_float4",
  "_float8",
  "_bool",
  "_uuid",
  "_date",
  "_time",
  "_timestamp",
  "_timestamptz",
  "_inet",
  "_cidr",
  "_macaddr",
  "_macaddr8",
]);

/**
 * A column can be written when PostgreSQL does not generate it and the editor
 * has a defined input for its type. Unknown/custom types stay read-only.
 */
export function isWritableColumn(column: RelationColumn): boolean {
  if (column.isGenerated || column.isIdentity) {
    return false;
  }

  const category = columnCategory(column);

  if (category === "array") {
    return WRITABLE_ARRAY_TYPES.has(column.typeName);
  }

  return !WRITE_UNSUPPORTED_CATEGORIES.has(category);
}

/**
 * Decide editability from catalog metadata. Only ordinary and partitioned
 * tables with a primary key qualify; `ctid` is never a row identity here.
 */
export function getEditingInfo(
  kind: RelationKind,
  columns: RelationColumn[],
  primaryKeyColumns: string[],
): DataEditingInfo {
  const base = {
    editable: false,
    primaryKeyColumns,
    updateColumns: [],
    insertColumns: [],
  };

  if (kind !== "table" && kind !== "partitioned_table") {
    return {
      ...base,
      reason:
        kind === "view" || kind === "materialized_view"
          ? "Views and materialized views are read-only. Edit records in their base table instead."
          : "This relation type does not support safe record editing.",
    };
  }

  if (primaryKeyColumns.length === 0) {
    return {
      ...base,
      reason:
        "This relation has no primary key. RowScope needs a primary key to identify a record safely.",
    };
  }

  const keySet = new Set(primaryKeyColumns);
  const insertColumns = columns.filter(isWritableColumn).map((column) => column.name);
  const updateColumns = columns
    .filter((column) => isWritableColumn(column) && !keySet.has(column.name))
    .map((column) => column.name);

  return {
    editable: true,
    reason: null,
    primaryKeyColumns,
    insertColumns,
    updateColumns,
  };
}

/** Build the RETURNING list from real catalog columns. */
export function returningClause(columns: RelationColumn[]): string {
  return [...columns.map(selectExpression), ROW_VERSION_SELECT].join(", ");
}

export function buildInsertStatement(options: {
  schema: string;
  relation: string;
  insertColumns: RelationColumn[];
  values: unknown[];
  returningColumns: RelationColumn[];
}): { text: string; values: unknown[] } {
  const relation = quoteRelation(options.schema, options.relation);
  const returning = returningClause(options.returningColumns);

  if (options.insertColumns.length === 0) {
    return {
      text: `INSERT INTO ${relation} DEFAULT VALUES RETURNING ${returning}`,
      values: [],
    };
  }

  const columns = options.insertColumns.map((column) => quoteIdentifier(column.name)).join(", ");
  const placeholders = options.values.map((_, index) => `$${index + 1}`).join(", ");

  return {
    text: `INSERT INTO ${relation} (${columns}) VALUES (${placeholders}) RETURNING ${returning}`,
    values: options.values,
  };
}

interface KeyPart {
  column: string;
  value: unknown;
}

function whereForKey(primaryKey: KeyPart[], params: SqlParameters): string {
  return primaryKey
    .map((entry) => `${quoteIdentifier(entry.column)} = ${params.add(entry.value)}`)
    .join(" AND ");
}

export function buildUpdateStatement(options: {
  schema: string;
  relation: string;
  changes: KeyPart[];
  primaryKey: KeyPart[];
  expectedVersion: string;
  returningColumns: RelationColumn[];
}): { text: string; values: unknown[] } {
  const params = new SqlParameters();
  const assignments = options.changes
    .map((entry) => `${quoteIdentifier(entry.column)} = ${params.add(entry.value)}`)
    .join(", ");
  const identity = whereForKey(options.primaryKey, params);
  const version = params.add(options.expectedVersion);
  const returning = returningClause(options.returningColumns);
  const relation = quoteRelation(options.schema, options.relation);

  return {
    text:
      `UPDATE ${relation} SET ${assignments} WHERE ${identity} ` +
      `AND xmin::text = ${version} RETURNING ${returning}`,
    values: params.values,
  };
}

export function buildDeleteStatement(options: {
  schema: string;
  relation: string;
  primaryKey: KeyPart[];
  expectedVersion: string;
}): { text: string; values: unknown[] } {
  const params = new SqlParameters();
  const identity = whereForKey(options.primaryKey, params);
  const version = params.add(options.expectedVersion);
  const relation = quoteRelation(options.schema, options.relation);

  return {
    text: `DELETE FROM ${relation} WHERE ${identity} AND xmin::text = ${version}`,
    values: params.values,
  };
}

export function buildExistsStatement(options: {
  schema: string;
  relation: string;
  primaryKey: KeyPart[];
}): { text: string; values: unknown[] } {
  const params = new SqlParameters();
  const identity = whereForKey(options.primaryKey, params);

  return {
    text:
      `SELECT 1 AS present FROM ${quoteRelation(options.schema, options.relation)} ` +
      `WHERE ${identity} LIMIT 1`,
    values: params.values,
  };
}
