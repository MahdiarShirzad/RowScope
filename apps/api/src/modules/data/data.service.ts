import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  DataFilter,
  DataRowsResponse,
  DataSort,
  DataTotal,
  RelationColumn,
} from "@rowscope/shared-types";
import { columnCategory, filterOperatorsFor, supportsTextSearch } from "@rowscope/shared-types";
import type { DataRowsQuery } from "@rowscope/validators";
import type { Pool, PoolClient } from "pg";

import { ExplorerService } from "../explorer/explorer.service.js";
import {
  readColumns,
  readPrimaryKey,
  resolveRelationForRows,
} from "../explorer/postgres-catalog.js";
import { toDataException } from "./data-errors.js";
import { getEditingInfo } from "./mutation-sql.js";
import {
  buildCountStatement,
  buildOrderBy,
  buildRowsStatement,
  buildWhereClause,
  DataQueryError,
  normalizeCell,
  ROW_VERSION_ALIAS,
  SqlParameters,
  type SearchSpec,
} from "./sql.js";

const ROW_TIMEOUT_MS = 15_000;
const COUNT_TIMEOUT_MS = 5_000;
const MAX_DEFAULT_SEARCH_COLUMNS = 10;

interface ValidatedFilter {
  filter: DataFilter;
  category: ReturnType<typeof columnCategory>;
}

/**
 * Read-only record browsing. Metadata is read from PostgreSQL catalogs on every
 * request so column names, types, and the primary key are never trusted from
 * the browser. All values are bound parameters.
 */
@Injectable()
export class DataService {
  constructor(@Inject(ExplorerService) private readonly explorer: ExplorerService) {}

  async rows(
    connectionId: string,
    database: string,
    schema: string,
    relationName: string,
    query: DataRowsQuery,
  ): Promise<DataRowsResponse> {
    const pool = await this.explorer.requireTargetPool(connectionId, database);

    try {
      return await this.#browse(pool, database, schema, relationName, query);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      if (error instanceof DataQueryError) {
        throw new BadRequestException(error.message);
      }

      throw toDataException(error);
    }
  }

  async #browse(
    pool: Pool,
    database: string,
    schema: string,
    relationName: string,
    query: DataRowsQuery,
  ): Promise<DataRowsResponse> {
    const relation = await resolveRelationForRows(pool, schema, relationName);

    if (!relation) {
      throw new NotFoundException(
        `Relation "${schema}.${relationName}" was not found in database "${database}", or the user cannot read it.`,
      );
    }

    const [allColumns, primaryKey] = await Promise.all([
      readColumns(pool, relation.oid),
      readPrimaryKey(pool, relation.oid),
    ]);

    if (allColumns.length === 0) {
      throw new NotFoundException(`Relation "${schema}.${relationName}" has no readable columns.`);
    }

    const editing = getEditingInfo(relation.kind, allColumns, primaryKey?.columns ?? []);
    const columns = this.#resolveColumns(allColumns, query.columns);
    const sort = this.#resolveSort(allColumns, query.sort);
    const filters = this.#resolveFilters(allColumns, query.filters);
    const search = this.#resolveSearch(allColumns, query);

    const params = new SqlParameters();
    const whereSql = buildWhereClause(filters, search, query.filterMatch, params);
    // Row paging appends LIMIT/OFFSET placeholders to the same parameter list.
    // Capture predicate values first so the separate count never sees them.
    const whereValues = [...params.values];
    const order = buildOrderBy(sort, primaryKey?.columns ?? [], relation.kind);

    const statement = buildRowsStatement({
      schema,
      relation: relationName,
      columns,
      whereSql,
      orderSql: order.sql,
      params,
      limit: query.limit + 1,
      offset: query.offset,
      includeVersion: editing.editable,
    });

    const result = await withTransaction(pool, ROW_TIMEOUT_MS, (client) =>
      client.query(statement.text, statement.values),
    );

    const rawRows = result.rows as Array<Record<string, unknown>>;
    const hasMore = rawRows.length > query.limit;
    const rows = rawRows.slice(0, query.limit).map((row) => ({
      values: Object.fromEntries(
        columns.map((column) => [column.name, normalizeCell(row[column.name])]),
      ),
      version: editing.editable ? String(row[ROW_VERSION_ALIAS] ?? "") || null : null,
    }));

    const total = await this.#resolveTotal(
      pool,
      query,
      filters,
      search,
      relation.estimatedRows,
      schema,
      relationName,
      whereSql,
      whereValues,
    );

    return {
      schema: relation.schema,
      relation: relation.name,
      kind: relation.kind,
      columns,
      rows,
      offset: query.offset,
      limit: query.limit,
      hasMore,
      total,
      ordering: {
        mode: order.mode,
        stable: order.stable,
        tieBreakerColumns: order.tieBreakerColumns,
      },
      sort: order.appliedSort,
      searchColumns: search?.columns.map((column) => column.name) ?? [],
      editing,
    };
  }

  #resolveColumns(allColumns: RelationColumn[], requested?: string[]): RelationColumn[] {
    if (!requested) {
      return allColumns;
    }

    const known = new Set(allColumns.map((column) => column.name));
    const missing = requested.filter((name) => !known.has(name));

    if (missing.length > 0) {
      throw new BadRequestException(`Unknown column: ${formatNames(missing)}.`);
    }

    const requestedSet = new Set(requested);

    return allColumns.filter((column) => requestedSet.has(column.name));
  }

  #resolveSort(allColumns: RelationColumn[], requested?: DataSort[]): DataSort[] {
    if (!requested || requested.length === 0) {
      return [];
    }

    const known = new Set(allColumns.map((column) => column.name));
    const missing = requested.filter((sort) => !known.has(sort.column)).map((sort) => sort.column);

    if (missing.length > 0) {
      throw new BadRequestException(`Cannot sort by unknown column: ${formatNames(missing)}.`);
    }

    return requested;
  }

  #resolveFilters(allColumns: RelationColumn[], requested?: DataFilter[]): ValidatedFilter[] {
    if (!requested || requested.length === 0) {
      return [];
    }

    const byName = new Map(allColumns.map((column) => [column.name, column]));
    const validated: ValidatedFilter[] = [];

    for (const filter of requested) {
      const column = byName.get(filter.column);

      if (!column) {
        throw new BadRequestException(`Cannot filter by unknown column: "${filter.column}".`);
      }

      const category = columnCategory(column);

      if (!filterOperatorsFor(category).includes(filter.operator)) {
        throw new BadRequestException(
          `The operator "${filter.operator}" is not supported for column "${column.name}" (${category}).`,
        );
      }

      validateFilterValue(filter);

      validated.push({ filter, category });
    }

    return validated;
  }

  #resolveSearch(allColumns: RelationColumn[], query: DataRowsQuery): SearchSpec | null {
    if (!query.search) {
      return null;
    }

    if (query.searchColumns) {
      const byName = new Map(allColumns.map((column) => [column.name, column]));
      const selected: RelationColumn[] = [];

      for (const name of query.searchColumns) {
        const column = byName.get(name);

        if (!column) {
          throw new BadRequestException(`Cannot search unknown column: "${name}".`);
        }

        if (!supportsTextSearch(columnCategory(column))) {
          throw new BadRequestException(`Column "${name}" cannot participate in text search.`);
        }

        selected.push(column);
      }

      return { value: query.search, columns: selected };
    }

    const searchable = allColumns
      .filter((column) => {
        const category = columnCategory(column);

        return (
          category === "text" ||
          category === "uuid" ||
          category === "enum" ||
          category === "network"
        );
      })
      .slice(0, MAX_DEFAULT_SEARCH_COLUMNS);

    if (searchable.length === 0) {
      throw new BadRequestException("This relation has no text columns to search.");
    }

    return { value: query.search, columns: searchable };
  }

  async #resolveTotal(
    pool: Pool,
    query: DataRowsQuery,
    filters: ValidatedFilter[],
    search: SearchSpec | null,
    estimatedRows: number | null,
    schema: string,
    relationName: string,
    whereSql: string,
    whereValues: unknown[],
  ): Promise<DataTotal | null> {
    if (query.count === "none") {
      return null;
    }

    if (query.count === "estimate") {
      if (filters.length > 0 || search) {
        // A catalog estimate cannot describe a filtered result set.
        return null;
      }

      return estimatedRows === null ? null : { mode: "estimated", value: estimatedRows };
    }

    const statement = buildCountStatement({
      schema,
      relation: relationName,
      whereSql,
      whereValues,
    });

    try {
      // A count may scan the relation. It runs separately with its own timeout
      // and never fails ordinary browsing if it is too expensive.
      const result = await withTransaction(pool, COUNT_TIMEOUT_MS, (client) =>
        client.query(statement.text, statement.values),
      );
      const raw = result.rows[0]?.count;
      const value = Number(raw);

      if (!Number.isFinite(value) || value < 0) {
        return null;
      }

      return { mode: "exact", value: Math.trunc(value) };
    } catch {
      return null;
    }
  }
}

function formatNames(names: string[]): string {
  return names
    .slice(0, 5)
    .map((name) => `"${name}"`)
    .join(", ");
}

function validateFilterValue(filter: DataFilter): void {
  const { operator, value } = filter;

  if (
    operator === "is_null" ||
    operator === "is_not_null" ||
    operator === "is_empty" ||
    operator === "is_not_empty"
  ) {
    return;
  }

  if (value === undefined) {
    throw new BadRequestException(`A value is required for the "${operator}" operator.`);
  }

  if (operator === "in" || operator === "not_in" || operator === "array_contains") {
    if (!Array.isArray(value) || value.length === 0) {
      throw new BadRequestException(
        `The "${operator}" operator needs a list with at least one value.`,
      );
    }

    return;
  }

  if (
    operator === "contains" ||
    operator === "not_contains" ||
    operator === "starts_with" ||
    operator === "ends_with"
  ) {
    if (typeof value !== "string") {
      throw new BadRequestException(`The "${operator}" operator needs a text value.`);
    }

    return;
  }

  if (operator === "json_contains") {
    if (typeof value !== "string") {
      throw new BadRequestException("JSON containment needs a JSON value.");
    }

    try {
      JSON.parse(value);
    } catch {
      throw new BadRequestException("The JSON filter value is not valid JSON.");
    }

    return;
  }

  if (Array.isArray(value)) {
    throw new BadRequestException(`The "${operator}" operator needs one value.`);
  }
}

async function withTransaction<T>(
  pool: Pool,
  timeoutMs: number,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${timeoutMs}`);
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
