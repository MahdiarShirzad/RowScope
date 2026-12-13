import { Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import type { ConnectionStatus } from "@rowscope/shared-types";
import { Pool } from "pg";

import { buildPoolConfig, type ResolvedConnectionConfig } from "./connection-config.js";
import { ConnectionAttemptError, describeConnectionFailure } from "./connection-errors.js";

export interface ConnectionState {
  status: ConnectionStatus;
  lastError?: string;
}

interface ManagedConnection {
  status: ConnectionStatus;
  /** Database configured on the saved connection served by the primary pool. */
  database: string;
  pool?: Pool;
  lastError?: string;
}

interface ManagedDatabasePool {
  pool: Pool;
  database: string;
}

/** Raised when a caller asks for a pool on a connection that is not active. */
export class ConnectionNotActiveError extends Error {
  constructor(readonly connectionId: string) {
    super("The connection is not active.");
    this.name = "ConnectionNotActiveError";
  }
}

/**
 * Bound the number of database-specific pools one active server connection may
 * hold. Metadata browsing can touch many databases; this keeps a single saved
 * connection from exhausting the server's connection limit.
 */
const MAX_DATABASE_POOLS_PER_CONNECTION = 4;

/**
 * Serializes lifecycle operations per connection. Without this, two concurrent
 * connect calls could each create a pool and leave one orphaned.
 */
class OperationQueue {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task, task);
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );

    return result;
  }
}

/**
 * Owns every active `pg.Pool`. A pool is only reported as connected after a
 * real query succeeds, and pools are always closed on disconnect, delete, and
 * application shutdown.
 */
@Injectable()
export class ConnectionPoolManager implements OnModuleDestroy {
  readonly #connections = new Map<string, ManagedConnection>();
  readonly #databasePools = new Map<string, Map<string, ManagedDatabasePool>>();
  readonly #queues = new Map<string, OperationQueue>();
  readonly #logger = new Logger(ConnectionPoolManager.name);

  getState(connectionId: string): ConnectionState {
    const connection = this.#connections.get(connectionId);

    if (!connection) {
      return { status: "disconnected" };
    }

    return {
      status: connection.status,
      ...(connection.lastError ? { lastError: connection.lastError } : {}),
    };
  }

  async connect(connectionId: string, config: ResolvedConnectionConfig): Promise<ConnectionState> {
    return this.#queueFor(connectionId).run(async () => {
      const existing = this.#connections.get(connectionId);

      if (existing?.status === "connected") {
        // Reuse the verified pool instead of opening a duplicate.
        return this.getState(connectionId);
      }

      if (existing?.pool) {
        await this.#endPool(existing.pool);
      }

      // A new primary session invalidates every database target opened by the
      // previous session, even if the saved connection was only in an error state.
      await this.#closeDatabasePools(connectionId);
      this.#connections.delete(connectionId);

      const pool = new Pool(buildPoolConfig(config));
      pool.on("error", (error: unknown) => {
        this.#handlePoolError(connectionId, pool, error);
      });

      this.#connections.set(connectionId, {
        status: "connecting",
        database: config.database,
        pool,
      });

      try {
        // A Pool is lazy; this query is the actual connection verification.
        await pool.query("SELECT 1");
      } catch (error) {
        const lastError = describeConnectionFailure(error);
        await this.#endPool(pool);
        this.#connections.set(connectionId, {
          status: "error",
          database: config.database,
          lastError,
        });
        this.#logger.warn(`PostgreSQL connection ${connectionId} failed: ${lastError}`);

        throw new ConnectionAttemptError(lastError);
      }

      const current = this.#connections.get(connectionId);

      if (current?.pool === pool) {
        current.status = "connected";
        delete current.lastError;
      }

      return this.getState(connectionId);
    });
  }

  /**
   * Fast path used by metadata endpoints: return an already-open pool without
   * reading credentials again. Returns undefined when the connection is not
   * active or the target has not been opened yet.
   */
  getActiveDatabasePool(connectionId: string, database: string): Pool | undefined {
    const connection = this.#connections.get(connectionId);

    if (!connection || connection.status !== "connected" || !connection.pool) {
      return undefined;
    }

    if (database === connection.database) {
      return connection.pool;
    }

    return this.#databasePools.get(connectionId)?.get(database)?.pool;
  }

  getActivePrimaryPool(connectionId: string): Pool | undefined {
    const connection = this.#connections.get(connectionId);

    return connection?.status === "connected" ? connection.pool : undefined;
  }

  /**
   * Return a verified pool that is bound to the requested database. The primary
   * pool is reused for the saved connection's own database; every other target
   * receives a lazily created, bounded, and reused pool. Pools are closed on
   * disconnect, delete, reconnect, and shutdown.
   */
  async getDatabasePool(
    connectionId: string,
    config: ResolvedConnectionConfig,
    database: string,
  ): Promise<Pool> {
    return this.#queueFor(connectionId).run(async () => {
      const connection = this.#connections.get(connectionId);

      if (!connection || connection.status !== "connected" || !connection.pool) {
        throw new ConnectionNotActiveError(connectionId);
      }

      if (database === connection.database) {
        return connection.pool;
      }

      const pools = this.#poolsFor(connectionId);
      const existing = pools.get(database);

      if (existing) {
        // Refresh insertion order so the least recently used pool is evicted.
        pools.delete(database);
        pools.set(database, existing);

        return existing.pool;
      }

      await this.#evictDatabasePoolIfNeeded(connectionId, pools);

      const pool = new Pool(buildPoolConfig({ ...config, database }));
      pool.on("error", (error: unknown) => {
        this.#handleDatabasePoolError(connectionId, database, pool, error);
      });

      try {
        await pool.query("SELECT 1");
      } catch (error) {
        await this.#endPool(pool);

        throw new ConnectionAttemptError(describeConnectionFailure(error));
      }

      pools.set(database, { pool, database });

      return pool;
    });
  }

  async disconnect(connectionId: string): Promise<ConnectionState> {
    return this.#queueFor(connectionId).run(async () => {
      const existing = this.#connections.get(connectionId);

      if (!existing) {
        return { status: "disconnected" };
      }

      existing.status = "disconnecting";
      await this.#closeDatabasePools(connectionId);

      if (existing.pool) {
        await this.#endPool(existing.pool);
      }

      this.#connections.delete(connectionId);

      return { status: "disconnected" };
    });
  }

  /** Close every pool. Called once during application shutdown. */
  async closeAll(): Promise<void> {
    const pools = [
      ...[...this.#connections.values()]
        .map((connection) => connection.pool)
        .filter((pool): pool is Pool => pool !== undefined),
      ...[...this.#databasePools.values()].flatMap((targets) =>
        [...targets.values()].map((target) => target.pool),
      ),
    ];

    this.#connections.clear();
    this.#databasePools.clear();
    await Promise.allSettled(pools.map((pool) => pool.end()));
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeAll();
  }

  #handlePoolError(connectionId: string, pool: Pool, error: unknown): void {
    const connection = this.#connections.get(connectionId);

    if (connection?.pool !== pool) {
      return;
    }

    connection.status = "error";
    connection.lastError = describeConnectionFailure(error);
    this.#logger.warn(`PostgreSQL pool for connection ${connectionId} reported an error.`);
  }

  /**
   * A database-specific pool failing must not poison the primary connection
   * state. Drop and close only the affected target so a later request can retry.
   */
  #handleDatabasePoolError(
    connectionId: string,
    database: string,
    pool: Pool,
    error: unknown,
  ): void {
    const pools = this.#databasePools.get(connectionId);
    const entry = pools?.get(database);

    if (!entry || entry.pool !== pool) {
      return;
    }

    pools?.delete(database);
    void this.#endPool(pool);
    this.#logger.warn(
      `PostgreSQL pool for connection ${connectionId} database "${database}" reported an error: ${describeConnectionFailure(error)}`,
    );
  }

  #poolsFor(connectionId: string): Map<string, ManagedDatabasePool> {
    const existing = this.#databasePools.get(connectionId);

    if (existing) {
      return existing;
    }

    const pools = new Map<string, ManagedDatabasePool>();
    this.#databasePools.set(connectionId, pools);

    return pools;
  }

  async #evictDatabasePoolIfNeeded(
    connectionId: string,
    pools: Map<string, ManagedDatabasePool>,
  ): Promise<void> {
    if (pools.size < MAX_DATABASE_POOLS_PER_CONNECTION) {
      return;
    }

    const oldest = pools.entries().next();

    if (oldest.done) {
      return;
    }

    const [database, entry] = oldest.value;
    pools.delete(database);
    await this.#endPool(entry.pool);
    this.#logger.debug(
      `Evicted least recently used database pool "${database}" for connection ${connectionId}.`,
    );
  }

  async #closeDatabasePools(connectionId: string): Promise<void> {
    const pools = this.#databasePools.get(connectionId);

    if (!pools) {
      return;
    }

    this.#databasePools.delete(connectionId);
    await Promise.allSettled([...pools.values()].map((entry) => entry.pool.end()));
  }

  #queueFor(connectionId: string): OperationQueue {
    const existing = this.#queues.get(connectionId);

    if (existing) {
      return existing;
    }

    const queue = new OperationQueue();
    this.#queues.set(connectionId, queue);

    return queue;
  }

  async #endPool(pool: Pool): Promise<void> {
    try {
      await pool.end();
    } catch {
      // Ending an already-closed pool is not an error worth surfacing.
    }
  }
}
