import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  DataDeleteRequest,
  DataDeleteResponse,
  DataEditingInfo,
  DataInsertRequest,
  DataMutationResponse,
  DataMutationScalar,
  DataMutationValue,
  DataUpdateRequest,
  RelationColumn,
} from "@rowscope/shared-types";
import { columnCategory } from "@rowscope/shared-types";
import type { Pool, PoolClient } from "pg";

import { ExplorerService } from "../explorer/explorer.service.js";
import {
  readColumns,
  readPrimaryKey,
  resolveRelationForRows,
  type ResolvedRelation,
} from "../explorer/postgres-catalog.js";
import { toMutationException } from "./data-errors.js";
import {
  buildDeleteStatement,
  buildExistsStatement,
  buildInsertStatement,
  buildUpdateStatement,
  getEditingInfo,
  isWritableColumn,
} from "./mutation-sql.js";
import { DataQueryError, normalizeCell, ROW_VERSION_ALIAS } from "./sql.js";

const MUTATION_TIMEOUT_MS = 15_000;
const INTEGER_PATTERN = /^[+-]?\d+$/;
const NUMERIC_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;

interface Metadata {
  relation: ResolvedRelation;
  columns: RelationColumn[];
  editing: DataEditingInfo;
}

interface KeyPart {
  column: string;
  value: unknown;
}

/**
 * Single-record mutations. Metadata and the primary key are re-read on every
 * request; the browser never supplies SQL, identifiers, or a WHERE clause.
 */
@Injectable()
export class DataMutationsService {
  constructor(@Inject(ExplorerService) private readonly explorer: ExplorerService) {}

  async insert(
    connectionId: string,
    database: string,
    schema: string,
    relationName: string,
    request: DataInsertRequest,
  ): Promise<DataMutationResponse> {
    const pool = await this.explorer.requireTargetPool(connectionId, database);

    try {
      return await this.#insert(pool, schema, relationName, request);
    } catch (error) {
      throw this.#translate(error);
    }
  }

  async update(
    connectionId: string,
    database: string,
    schema: string,
    relationName: string,
    request: DataUpdateRequest,
  ): Promise<DataMutationResponse> {
    const pool = await this.explorer.requireTargetPool(connectionId, database);

    try {
      return await this.#update(pool, schema, relationName, request);
    } catch (error) {
      throw this.#translate(error);
    }
  }

  async delete(
    connectionId: string,
    database: string,
    schema: string,
    relationName: string,
    request: DataDeleteRequest,
  ): Promise<DataDeleteResponse> {
    const pool = await this.explorer.requireTargetPool(connectionId, database);

    try {
      return await this.#delete(pool, schema, relationName, request);
    } catch (error) {
      throw this.#translate(error);
    }
  }

  #translate(error: unknown): Error {
    if (error instanceof HttpException) {
      return error;
    }

    if (error instanceof DataQueryError) {
      return new BadRequestException(error.message);
    }

    return toMutationException(error);
  }

  async #load(pool: Pool, schema: string, relationName: string): Promise<Metadata> {
    const relation = await resolveRelationForRows(pool, schema, relationName);

    if (!relation) {
      throw new NotFoundException(`Relation "${schema}.${relationName}" was not found.`);
    }

    const [columns, primaryKey] = await Promise.all([
      readColumns(pool, relation.oid),
      readPrimaryKey(pool, relation.oid),
    ]);

    if (columns.length === 0) {
      throw new NotFoundException(`Relation "${schema}.${relationName}" has no columns.`);
    }

    const editing = getEditingInfo(relation.kind, columns, primaryKey?.columns ?? []);

    return { relation, columns, editing };
  }

  #requireEditable(metadata: Metadata): void {
    if (!metadata.editing.editable) {
      throw new BadRequestException(metadata.editing.reason ?? "This relation is read-only.");
    }
  }

  async #insert(
    pool: Pool,
    schema: string,
    relationName: string,
    request: DataInsertRequest,
  ): Promise<DataMutationResponse> {
    const metadata = await this.#load(pool, schema, relationName);
    this.#requireEditable(metadata);

    const allowed = new Set(metadata.editing.insertColumns);
    const names = Object.keys(request.values);

    for (const name of names) {
      if (!allowed.has(name)) {
        throw new BadRequestException(`Column "${name}" cannot be written in this relation.`);
      }
    }

    const selected = metadata.columns.filter((column) => names.includes(column.name));
    const values = selected.map((column) => normalizeValue(column, request.values[column.name]!));
    const statement = buildInsertStatement({
      schema,
      relation: relationName,
      insertColumns: selected,
      values,
      returningColumns: metadata.columns,
    });

    const result = await withTransaction(pool, (client) =>
      client.query(statement.text, statement.values),
    );
    const row = result.rows[0];

    if (!row) {
      throw new BadRequestException("PostgreSQL did not return the inserted record.");
    }

    return { row: this.#toRow(row, metadata.columns), editing: metadata.editing };
  }

  async #update(
    pool: Pool,
    schema: string,
    relationName: string,
    request: DataUpdateRequest,
  ): Promise<DataMutationResponse> {
    const metadata = await this.#load(pool, schema, relationName);
    this.#requireEditable(metadata);

    const primaryKey = this.#primaryKey(metadata, request.primaryKey);
    const allowed = new Set(metadata.editing.updateColumns);
    const names = Object.keys(request.changes);

    if (names.length === 0) {
      throw new BadRequestException("Provide at least one changed column.");
    }

    for (const name of names) {
      if (!allowed.has(name)) {
        throw new BadRequestException(`Column "${name}" cannot be updated in this relation.`);
      }
    }

    const selected = metadata.columns.filter((column) => names.includes(column.name));
    const changes: KeyPart[] = selected.map((column) => ({
      column: column.name,
      value: normalizeValue(column, request.changes[column.name]!),
    }));

    const statement = buildUpdateStatement({
      schema,
      relation: relationName,
      changes,
      primaryKey,
      expectedVersion: request.expectedVersion,
      returningColumns: metadata.columns,
    });

    const outcome = await withTransaction(pool, async (client) => {
      const result = await client.query(statement.text, statement.values);

      if (result.rows[0]) {
        return { row: result.rows[0] as Record<string, unknown>, missing: false };
      }

      const exists = await rowExists(client, schema, relationName, primaryKey);

      return { row: null, missing: !exists };
    });

    if (!outcome.row) {
      if (outcome.missing) {
        throw new NotFoundException("This record no longer exists. Refresh the records.");
      }

      throw new ConflictException(
        "This record changed since it was loaded. Refresh the records and try again.",
      );
    }

    return { row: this.#toRow(outcome.row, metadata.columns), editing: metadata.editing };
  }

  async #delete(
    pool: Pool,
    schema: string,
    relationName: string,
    request: DataDeleteRequest,
  ): Promise<DataDeleteResponse> {
    const metadata = await this.#load(pool, schema, relationName);
    this.#requireEditable(metadata);

    const primaryKey = this.#primaryKey(metadata, request.primaryKey);
    const statement = buildDeleteStatement({
      schema,
      relation: relationName,
      primaryKey,
      expectedVersion: request.expectedVersion,
    });

    const outcome = await withTransaction(pool, async (client) => {
      const result = await client.query(statement.text, statement.values);

      if ((result.rowCount ?? 0) > 0) {
        return "deleted" as const;
      }

      const exists = await rowExists(client, schema, relationName, primaryKey);

      return exists ? ("conflict" as const) : ("missing" as const);
    });

    if (outcome === "missing") {
      throw new NotFoundException("This record no longer exists. Refresh the records.");
    }

    if (outcome === "conflict") {
      throw new ConflictException(
        "This record changed since it was loaded. Refresh the records and try again.",
      );
    }

    return { deleted: true };
  }

  #primaryKey(metadata: Metadata, requested: Record<string, DataMutationScalar>): KeyPart[] {
    const expected = metadata.editing.primaryKeyColumns;
    const expectedSet = new Set(expected);
    const requestedNames = Object.keys(requested);

    for (const name of requestedNames) {
      if (!expectedSet.has(name)) {
        throw new BadRequestException(`"${name}" is not part of this relation's primary key.`);
      }
    }

    for (const name of expected) {
      if (!(name in requested)) {
        throw new BadRequestException(`The primary key value for "${name}" is required.`);
      }
    }

    return expected.map((name) => {
      const column = metadata.columns.find((entry) => entry.name === name);

      if (!column) {
        throw new BadRequestException(`Primary key column "${name}" was not found.`);
      }

      return { column: name, value: normalizeKeyValue(column, requested[name]!) };
    });
  }

  #toRow(row: Record<string, unknown>, columns: RelationColumn[]) {
    return {
      values: Object.fromEntries(
        columns.map((column) => [column.name, normalizeCell(row[column.name])]),
      ),
      version: String(row[ROW_VERSION_ALIAS] ?? "") || null,
    };
  }
}

function normalizeKeyValue(column: RelationColumn, value: DataMutationScalar): unknown {
  if (value === null || value === undefined || typeof value === "object") {
    throw new BadRequestException(`The primary key value for "${column.name}" is not valid.`);
  }

  return normalizeValue(column, value);
}

function normalizeValue(column: RelationColumn, value: DataMutationValue): unknown {
  if (value === null) {
    if (!column.nullable) {
      throw new BadRequestException(`Column "${column.name}" cannot be NULL.`);
    }

    return null;
  }

  const category = columnCategory(column);

  if (Array.isArray(value)) {
    if (category !== "array") {
      throw new BadRequestException(`Column "${column.name}" does not accept an array.`);
    }

    if (!isWritableColumn(column)) {
      throw new BadRequestException(`Column "${column.name}" cannot be written.`);
    }

    return value.map((entry) => {
      if (entry === null || typeof entry === "object") {
        throw new BadRequestException(
          `Array values for "${column.name}" must be text, numbers, or booleans.`,
        );
      }

      return entry;
    });
  }

  if (typeof value === "object") {
    throw new BadRequestException(`Column "${column.name}" does not accept an object value.`);
  }

  switch (category) {
    case "number": {
      const numeric = typeof value === "number" ? value : Number(value);

      if (!Number.isFinite(numeric)) {
        throw new BadRequestException(`Column "${column.name}" needs a number.`);
      }

      return numeric;
    }
    case "bigint": {
      if (typeof value === "number" && !Number.isSafeInteger(value)) {
        throw new BadRequestException(
          `Column "${column.name}" needs a bigint sent as a string to keep precision.`,
        );
      }

      const text = String(value);

      if (!INTEGER_PATTERN.test(text)) {
        throw new BadRequestException(`Column "${column.name}" needs a whole number.`);
      }

      return text;
    }
    case "numeric": {
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new BadRequestException(`Column "${column.name}" needs a number.`);
      }

      const text = String(value);

      if (!NUMERIC_PATTERN.test(text)) {
        throw new BadRequestException(`Column "${column.name}" needs a valid decimal number.`);
      }

      return text;
    }
    case "boolean": {
      if (typeof value === "boolean") {
        return value;
      }

      if (value === "true" || value === "false") {
        return value === "true";
      }

      throw new BadRequestException(`Column "${column.name}" needs true or false.`);
    }
    case "json": {
      if (typeof value !== "string") {
        throw new BadRequestException(`Column "${column.name}" needs JSON text.`);
      }

      try {
        JSON.parse(value);
      } catch {
        throw new BadRequestException(`The JSON value for "${column.name}" is not valid.`);
      }

      return value;
    }
    case "text":
    case "enum":
    case "uuid":
    case "network":
    case "date":
    case "time":
    case "timestamp":
    case "timestamptz": {
      if (typeof value !== "string") {
        throw new BadRequestException(`Column "${column.name}" needs a text value.`);
      }

      return value;
    }
    default:
      throw new BadRequestException(`Column "${column.name}" cannot be written by the editor.`);
  }
}

async function rowExists(
  client: PoolClient,
  schema: string,
  relation: string,
  primaryKey: KeyPart[],
): Promise<boolean> {
  const statement = buildExistsStatement({ schema, relation, primaryKey });
  const result = await client.query(statement.text, statement.values);

  return result.rows.length > 0;
}

async function withTransaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${MUTATION_TIMEOUT_MS}`);
    const result = await run(client);
    await client.query("COMMIT");

    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);

    throw error;
  } finally {
    client.release();
  }
}
