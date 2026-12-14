import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  DataCellValue,
  SqlExecuteRequest,
  SqlExecutionResponse,
  SqlHistoryEntry,
  SqlHistoryStatus,
  SqlResultColumn,
  SqlResultSet,
} from "@rowscope/shared-types";
import { Client, Query, types as pgTypes, type PoolClient, type QueryResult } from "pg";

import { normalizeCell } from "../data/sql.js";
import { ConnectionService } from "../connections/connections.service.js";
import { ExplorerService } from "../explorer/explorer.service.js";
import { QueryHistoryRepository } from "./query-history-repository.js";
import { sqlExceptionMessage, toSqlException } from "./sql-errors.js";

interface ActiveExecution {
  connectionId: string;
  database: string;
  client: PoolClient | null;
  query: Query | null;
  cancelRequested: boolean;
  cancelled: boolean;
}

interface QueryOutcome {
  status: "success" | "cancelled";
  results: SqlResultSet[];
  returnedRows: number;
  truncated: boolean;
}

const TEMPORAL_TYPE_OIDS = [1082, 1083, 1266, 1114, 1184, 1186] as const;

const DATA_TYPE_NAMES: Record<number, string> = {
  16: "boolean",
  17: "bytea",
  18: "char",
  19: "name",
  20: "bigint",
  21: "smallint",
  23: "integer",
  24: "regproc",
  25: "text",
  26: "oid",
  114: "json",
  142: "xml",
  600: "point",
  650: "cidr",
  700: "real",
  701: "double precision",
  790: "money",
  829: "macaddr",
  869: "inet",
  1042: "character",
  1043: "character varying",
  1082: "date",
  1083: "time without time zone",
  1114: "timestamp without time zone",
  1184: "timestamp with time zone",
  1186: "interval",
  1266: "time with time zone",
  1700: "numeric",
  2950: "uuid",
  3802: "jsonb",
  1000: "boolean[]",
  1001: "bytea[]",
  1005: "smallint[]",
  1007: "integer[]",
  1009: "text[]",
  1015: "character varying[]",
  1016: "bigint[]",
  1021: "real[]",
  1022: "double precision[]",
  1231: "numeric[]",
  1182: "date[]",
  1183: "time without time zone[]",
  1115: "timestamp without time zone[]",
  1185: "timestamp with time zone[]",
  199: "json[]",
  3807: "jsonb[]",
  2951: "uuid[]",
};

/**
 * Runs user SQL on a client from the existing managed pool. Each request uses
 * one client so multi-statement scripts and explicit BEGIN/COMMIT keep their
 * normal semantics. No transaction is added around user SQL.
 */
@Injectable()
export class SqlExecutionService implements OnModuleDestroy {
  readonly #active = new Map<string, ActiveExecution>();
  readonly #logger = new Logger(SqlExecutionService.name);
  readonly #timeoutMs: number;
  readonly #maxRows: number;

  constructor(
    @Inject(ExplorerService) private readonly explorer: ExplorerService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(QueryHistoryRepository) private readonly history: QueryHistoryRepository,
    @Inject(ConfigService) config: ConfigService,
  ) {
    this.#timeoutMs = config.get<number>("ROWSCOPE_SQL_TIMEOUT_MS") ?? 30_000;
    this.#maxRows = config.get<number>("ROWSCOPE_SQL_MAX_ROWS") ?? 1_000;
  }

  async execute(
    connectionId: string,
    database: string,
    request: SqlExecuteRequest,
  ): Promise<SqlExecutionResponse> {
    if (this.#active.has(request.executionId)) {
      throw new ConflictException("This execution is already running.");
    }

    const entry: ActiveExecution = {
      connectionId,
      database,
      client: null,
      query: null,
      cancelRequested: false,
      cancelled: false,
    };
    this.#active.set(request.executionId, entry);

    const started = performance.now();
    const connectionName = this.connections.nameFor(connectionId);
    let response: QueryOutcome | null = null;
    let transactionRolledBack = false;
    let recordedError: Error | null = null;

    try {
      const pool = await this.explorer.requireTargetPool(connectionId, database);
      const client = await pool.connect();
      entry.client = client;

      if (entry.cancelRequested) {
        entry.cancelled = true;
        response = emptyOutcome("cancelled");
      } else {
        await client.query(`SET statement_timeout = ${this.#timeoutMs}`);
        applyTextParsers(client);

        if (entry.cancelRequested) {
          entry.cancelled = true;
          response = emptyOutcome("cancelled");
        } else {
          const { query, result } = startQuery(client, request.sql, request.parameters);
          entry.query = query;

          try {
            const raw = await result;
            response = this.#toOutcome(raw);
          } catch (error) {
            if (entry.cancelRequested) {
              entry.cancelled = true;
              response = emptyOutcome("cancelled");
            } else {
              const mapped = toSqlException(error);
              recordedError = mapped;
              throw mapped;
            }
          }
        }
      }
    } catch (error) {
      const mapped = recordedError ?? toSqlException(error);
      this.#record(connectionId, connectionName, database, request, {
        status: "error",
        durationMs: Math.round(performance.now() - started),
        rowCount: 0,
        errorMessage: sqlExceptionMessage(mapped),
      });

      throw mapped;
    } finally {
      const client = entry.client;

      if (client) {
        try {
          const status = client.getTransactionStatus();

          if (status === "T" || status === "E") {
            await client.query("ROLLBACK");
            transactionRolledBack = true;
          }
        } catch {
          // A dead connection cannot commit or roll back anything.
        }

        restoreTextParsers(client);
        client.release();
      }

      this.#active.delete(request.executionId);
    }

    const durationMs = Math.round(performance.now() - started);
    const outcome = response ?? emptyOutcome(entry.cancelled ? "cancelled" : "success");

    this.#record(connectionId, connectionName, database, request, {
      status: outcome.status === "cancelled" ? "cancelled" : "success",
      durationMs,
      rowCount: outcome.returnedRows,
      errorMessage: null,
    });

    return {
      executionId: request.executionId,
      database,
      status: outcome.status,
      results: outcome.results,
      returnedRows: outcome.returnedRows,
      truncated: outcome.truncated,
      durationMs,
      transactionRolledBack,
    };
  }

  /** Ask PostgreSQL to cancel one running execution. */
  async cancel(
    connectionId: string,
    database: string,
    executionId: string,
  ): Promise<{ cancelled: boolean }> {
    const entry = this.#active.get(executionId);

    if (!entry || entry.connectionId !== connectionId || entry.database !== database) {
      return { cancelled: false };
    }

    entry.cancelRequested = true;

    if (entry.client && entry.query) {
      try {
        sendCancel(entry.client, entry.query);
      } catch (error) {
        this.#logger.warn(
          `Could not send cancellation for execution ${executionId}: ${
            error instanceof Error ? error.name : "unknown error"
          }.`,
        );
      }
    }

    return { cancelled: true };
  }

  async onModuleDestroy(): Promise<void> {
    for (const [executionId, entry] of this.#active) {
      entry.cancelRequested = true;

      if (entry.client && entry.query) {
        try {
          sendCancel(entry.client, entry.query);
        } catch {
          // Shutdown is best-effort.
        }
      }

      this.#logger.debug(`Cancelled active SQL execution ${executionId} during shutdown.`);
    }
  }

  #toOutcome(raw: QueryResult | QueryResult[]): QueryOutcome {
    const sets = Array.isArray(raw) ? raw : [raw];
    const results: SqlResultSet[] = [];
    let remaining = this.#maxRows;
    let returnedRows = 0;
    let truncated = false;

    for (const set of sets) {
      const allRows = Array.isArray(set.rows) ? (set.rows as unknown[][]) : [];
      const take = Math.max(0, Math.min(allRows.length, remaining));
      const rows = allRows.slice(0, take).map((row) => row.map(normalizeSqlCell));
      const setTruncated = allRows.length > take;

      if (setTruncated) {
        truncated = true;
      }

      remaining -= take;
      returnedRows += take;
      results.push({
        command: set.command,
        columns: set.fields.map(toColumn),
        rows,
        returnedRows: take,
        affectedRows: set.rowCount === null ? null : set.rowCount,
        truncated: setTruncated,
      });
    }

    return { status: "success", results, returnedRows, truncated };
  }

  #record(
    connectionId: string,
    connectionName: string,
    database: string,
    request: SqlExecuteRequest,
    outcome: {
      status: SqlHistoryStatus;
      durationMs: number;
      rowCount: number;
      errorMessage: string | null;
    },
  ): void {
    const entry: SqlHistoryEntry = {
      id: randomUUID(),
      connectionId,
      connectionName,
      database,
      sql: request.sql,
      status: outcome.status,
      durationMs: outcome.durationMs,
      rowCount: outcome.rowCount,
      errorMessage: outcome.errorMessage,
      createdAt: new Date().toISOString(),
    };

    try {
      this.history.insert(entry);
    } catch (error) {
      // History must never hide a successful query result.
      this.#logger.warn(
        `Could not write SQL history: ${error instanceof Error ? error.name : "unknown error"}.`,
      );
    }
  }
}

function emptyOutcome(status: "success" | "cancelled"): QueryOutcome {
  return { status, results: [], returnedRows: 0, truncated: false };
}

function toColumn(field: { name: string; dataTypeID: number }): SqlResultColumn {
  return {
    name: field.name,
    dataType: DATA_TYPE_NAMES[field.dataTypeID] ?? null,
    dataTypeId: field.dataTypeID,
  };
}

function normalizeSqlCell(value: unknown): DataCellValue {
  return normalizeCell(value);
}

function startQuery(
  client: PoolClient,
  sql: string,
  values: unknown[] | undefined,
): { query: Query; result: Promise<QueryResult | QueryResult[]> } {
  // The runtime supports `rowMode`, but the bundled type definition omits it.
  const query = new Query({ text: sql, values, rowMode: "array" } as never);
  const result = new Promise<QueryResult | QueryResult[]>((resolve, reject) => {
    (query as unknown as { callback: typeof callback }).callback = callback;

    function callback(error: Error | null, value: QueryResult | QueryResult[]) {
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    }

    (client as unknown as { query: (config: Query) => void }).query(query);
  });

  return { query, result };
}

/**
 * PostgreSQL cancellation needs a second connection. Calling `cancel` on the
 * busy client would reuse its socket and corrupt the protocol, so create a
 * short-lived client with the same connection settings and use it only to
 * open the cancel connection. No query or authentication runs on it.
 */
function sendCancel(client: PoolClient, query: Query): void {
  const { connectionParameters } = client as unknown as {
    connectionParameters: ConstructorParameters<typeof Client>[0];
  };
  const cancelClient = new Client(connectionParameters);

  cancelClient.on("error", () => undefined);
  (cancelClient as unknown as { cancel: (target: PoolClient, query: Query) => void }).cancel(
    client,
    query,
  );

  // The server closes the cancel connection after it handles the request.
  // A fallback close prevents a lingering socket if the cancel never arrives.
  const timer = setTimeout(() => {
    void cancelClient.end().catch(() => undefined);
  }, 1_000);
  timer.unref();
}

function applyTextParsers(client: PoolClient): void {
  for (const oid of TEMPORAL_TYPE_OIDS) {
    client.setTypeParser(oid, "text", (value: string) => value);
  }
}

function restoreTextParsers(client: PoolClient): void {
  for (const oid of TEMPORAL_TYPE_OIDS) {
    client.setTypeParser(oid, "text", pgTypes.getTypeParser(oid, "text"));
  }
}
