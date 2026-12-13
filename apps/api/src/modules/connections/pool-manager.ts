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
  pool?: Pool;
  lastError?: string;
}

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

      this.#connections.delete(connectionId);

      const pool = new Pool(buildPoolConfig(config));
      pool.on("error", (error: unknown) => {
        this.#handlePoolError(connectionId, pool, error);
      });

      this.#connections.set(connectionId, { status: "connecting", pool });

      try {
        // A Pool is lazy; this query is the actual connection verification.
        await pool.query("SELECT 1");
      } catch (error) {
        const lastError = describeConnectionFailure(error);
        await this.#endPool(pool);
        this.#connections.set(connectionId, { status: "error", lastError });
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

  async disconnect(connectionId: string): Promise<ConnectionState> {
    return this.#queueFor(connectionId).run(async () => {
      const existing = this.#connections.get(connectionId);

      if (!existing) {
        return { status: "disconnected" };
      }

      if (existing.pool) {
        existing.status = "disconnecting";
        await this.#endPool(existing.pool);
      }

      this.#connections.delete(connectionId);

      return { status: "disconnected" };
    });
  }

  /** Close every pool. Called once during application shutdown. */
  async closeAll(): Promise<void> {
    const pools = [...this.#connections.values()]
      .map((connection) => connection.pool)
      .filter((pool): pool is Pool => pool !== undefined);

    this.#connections.clear();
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
