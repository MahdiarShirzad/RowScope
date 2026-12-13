import { Injectable } from "@nestjs/common";
import type { ConnectionTestResult } from "@rowscope/shared-types";
import { Pool } from "pg";

import { buildPoolConfig, type ResolvedConnectionConfig } from "./connection-config.js";
import { describeConnectionFailure } from "./connection-errors.js";

/**
 * Proves connectivity with a throwaway pool. A test never registers a saved or
 * active connection, and the temporary pool is always closed before returning.
 */
@Injectable()
export class ConnectionTester {
  async test(config: ResolvedConnectionConfig): Promise<ConnectionTestResult> {
    const pool = new Pool(buildPoolConfig(config));
    const startedAt = performance.now();

    const latency = () => Math.max(0, Math.round(performance.now() - startedAt));

    try {
      // Creating a pool is lazy; a real query is what proves the connection.
      await pool.query("SELECT 1");

      const serverVersion = await this.#readServerVersion(pool);

      return {
        success: true,
        message: "Connection established successfully.",
        latencyMs: latency(),
        ...(serverVersion ? { serverVersion } : {}),
      };
    } catch (error) {
      return {
        success: false,
        message: describeConnectionFailure(error),
        latencyMs: latency(),
      };
    } finally {
      await pool.end().catch(() => undefined);
    }
  }

  async #readServerVersion(pool: Pool): Promise<string | undefined> {
    try {
      const result = await pool.query<{ server_version: string }>("SHOW server_version");

      return result.rows[0]?.server_version;
    } catch {
      // Version reporting is a convenience, not part of the connectivity check.
      return undefined;
    }
  }
}
