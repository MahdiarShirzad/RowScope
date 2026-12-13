import { randomUUID } from "node:crypto";

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type {
  ConnectionStatusResponse,
  ConnectionSummary,
  ConnectionTestResult,
} from "@rowscope/shared-types";
import type { ConnectionTestInput, ConnectionWriteInput } from "@rowscope/validators";

import {
  ConnectionConfigError,
  resolveConnectionInput,
  type ResolvedConnectionConfig,
} from "./connection-config.js";
import { ConnectionAttemptError } from "./connection-errors.js";
import { ConnectionTester } from "./connection-tester.js";
import {
  CREDENTIAL_STORE,
  CredentialStoreUnavailableError,
} from "./credentials/credential-store.js";
import type { CredentialStore } from "./credentials/credential-store.js";
import {
  ConnectionRepository,
  isUniqueConstraintError,
  type ConnectionRecord,
} from "./metadata/connection-repository.js";
import { ConnectionPoolManager } from "./pool-manager.js";

const DUPLICATE_NAME_MESSAGE = "A connection with this name already exists.";
const MISSING_PASSWORD_MESSAGE =
  "The saved password could not be retrieved from the system credential store. " +
  "Edit the connection and set the password again.";

@Injectable()
export class ConnectionService {
  constructor(
    @Inject(ConnectionRepository) private readonly repository: ConnectionRepository,
    @Inject(CREDENTIAL_STORE) private readonly credentials: CredentialStore,
    @Inject(ConnectionTester) private readonly tester: ConnectionTester,
    @Inject(ConnectionPoolManager) private readonly pools: ConnectionPoolManager,
  ) {}

  async list(): Promise<ConnectionSummary[]> {
    const records = this.repository.list();

    return Promise.all(records.map((record) => this.#toSummary(record)));
  }

  async create(input: ConnectionWriteInput): Promise<ConnectionSummary> {
    const config = this.#resolve(input);

    if (this.repository.findByName(input.name)) {
      throw new ConflictException(DUPLICATE_NAME_MESSAGE);
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    let credentialId: string | null = null;

    if (config.password) {
      const newCredentialId = randomUUID();
      const password = config.password;
      await this.#withCredentials(() => this.credentials.set(newCredentialId, password));
      credentialId = newCredentialId;
    }

    const record: ConnectionRecord = {
      id,
      name: input.name,
      host: config.host,
      port: config.port,
      database: config.database,
      username: config.username,
      sslMode: config.sslMode,
      credentialId,
      createdAt: now,
      updatedAt: now,
    };

    try {
      this.repository.insert(record);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        if (credentialId) {
          await this.credentials.delete(credentialId).catch(() => undefined);
        }

        throw new ConflictException(DUPLICATE_NAME_MESSAGE);
      }

      throw error;
    }

    return this.#toSummary(record);
  }

  async update(id: string, input: ConnectionWriteInput): Promise<ConnectionSummary> {
    const existing = this.#findRecord(id);
    const config = this.#resolve(input);

    const nameConflict = this.repository.findByName(input.name);

    if (nameConflict && nameConflict.id !== id) {
      throw new ConflictException(DUPLICATE_NAME_MESSAGE);
    }

    let credentialId = existing.credentialId;

    if (config.password) {
      const password = config.password;

      if (!credentialId) {
        credentialId = randomUUID();
      }

      const targetCredentialId = credentialId;
      await this.#withCredentials(() => this.credentials.set(targetCredentialId, password));
    }

    const record: ConnectionRecord = {
      ...existing,
      name: input.name,
      host: config.host,
      port: config.port,
      database: config.database,
      username: config.username,
      sslMode: config.sslMode,
      credentialId,
      updatedAt: new Date().toISOString(),
    };

    try {
      this.repository.update(record);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(DUPLICATE_NAME_MESSAGE);
      }

      throw error;
    }

    // A pool created with the previous configuration must not be reused.
    await this.pools.disconnect(id);

    return this.#toSummary(record);
  }

  async delete(id: string): Promise<void> {
    const existing = this.#findRecord(id);

    await this.pools.disconnect(id);

    if (existing.credentialId) {
      const credentialId = existing.credentialId;
      await this.#withCredentials(() => this.credentials.delete(credentialId));
    }

    this.repository.delete(id);
  }

  async test(input: ConnectionTestInput): Promise<ConnectionTestResult> {
    const config = this.#resolve(input);

    return this.tester.test(config);
  }

  async connect(id: string): Promise<ConnectionStatusResponse> {
    const record = this.#findRecord(id);
    const config = await this.#runtimeConfig(record);
    const state = await this.#withConnectionAttempt(() => this.pools.connect(id, config));

    return { id, ...state };
  }

  async disconnect(id: string): Promise<ConnectionStatusResponse> {
    this.#findRecord(id);
    const state = await this.pools.disconnect(id);

    return { id, ...state };
  }

  /**
   * Resolve the runtime configuration for an active connection. Explorer
   * requests must never operate on a saved but disconnected connection, and the
   * password is read from the OS credential store only on the server.
   */
  async requireActiveConfig(id: string): Promise<ResolvedConnectionConfig> {
    const record = this.#findRecord(id);
    const state = this.pools.getState(id);

    if (state.status !== "connected") {
      throw new ConflictException(
        "The connection is not active. Connect it before exploring its databases.",
      );
    }

    return this.#runtimeConfig(record);
  }

  /** Saved display name for non-sensitive context such as query history. */
  nameFor(id: string): string {
    return this.#findRecord(id).name;
  }

  status(id: string): ConnectionStatusResponse {
    this.#findRecord(id);

    return { id, ...this.pools.getState(id) };
  }

  #findRecord(id: string): ConnectionRecord {
    const record = this.repository.findById(id);

    if (!record) {
      throw new NotFoundException(`Connection ${id} was not found.`);
    }

    return record;
  }

  async #runtimeConfig(record: ConnectionRecord): Promise<ResolvedConnectionConfig> {
    let password: string | undefined;

    if (record.credentialId) {
      const credentialId = record.credentialId;
      const stored = await this.#withCredentials(() => this.credentials.get(credentialId));

      if (stored === null) {
        throw new ConflictException(MISSING_PASSWORD_MESSAGE);
      }

      password = stored;
    }

    return {
      host: record.host,
      port: record.port,
      database: record.database,
      username: record.username,
      sslMode: record.sslMode,
      password,
    };
  }

  async #toSummary(record: ConnectionRecord): Promise<ConnectionSummary> {
    const hasPassword = record.credentialId
      ? await this.credentials.has(record.credentialId)
      : false;
    const state = this.pools.getState(record.id);

    return {
      id: record.id,
      name: record.name,
      host: record.host,
      port: record.port,
      database: record.database,
      username: record.username,
      sslMode: record.sslMode,
      hasPassword,
      status: state.status,
      ...(state.lastError ? { lastError: state.lastError } : {}),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #resolve(input: ConnectionWriteInput | ConnectionTestInput): ResolvedConnectionConfig {
    try {
      return resolveConnectionInput(input);
    } catch (error) {
      if (error instanceof ConnectionConfigError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }
  }

  async #withCredentials<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof CredentialStoreUnavailableError) {
        throw new ServiceUnavailableException(error.message);
      }

      throw error;
    }
  }

  async #withConnectionAttempt<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ConnectionAttemptError) {
        throw new BadGatewayException(error.safeMessage);
      }

      throw error;
    }
  }
}
