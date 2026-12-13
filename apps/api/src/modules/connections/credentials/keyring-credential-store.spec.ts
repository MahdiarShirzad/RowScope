import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CREDENTIAL_SERVICE_NAME,
  CredentialStoreUnavailableError,
} from "./credential-store.js";

const keyring = vi.hoisted(() => {
  class AsyncEntry {
    static readonly entries = new Map<string, string>();
    static readonly instances: AsyncEntry[] = [];
    static failure: Error | null = null;

    readonly service: string;
    readonly username: string;
    readonly options: unknown;

    constructor(service: string, username: string, options?: unknown) {
      this.service = service;
      this.username = username;
      this.options = options;
      AsyncEntry.instances.push(this);
    }

    async setPassword(password: string): Promise<void> {
      AsyncEntry.throwIfUnavailable();
      AsyncEntry.entries.set(this.username, password);
    }

    async getPassword(): Promise<string | null> {
      AsyncEntry.throwIfUnavailable();

      return AsyncEntry.entries.get(this.username) ?? null;
    }

    async deletePassword(): Promise<boolean> {
      AsyncEntry.throwIfUnavailable();

      return AsyncEntry.entries.delete(this.username);
    }

    private static throwIfUnavailable(): void {
      if (AsyncEntry.failure) {
        throw AsyncEntry.failure;
      }
    }
  }

  return { AsyncEntry };
});

vi.mock("@napi-rs/keyring", () => ({ AsyncEntry: keyring.AsyncEntry }));

const { KeyringCredentialStore } = await import("./keyring-credential-store.js");

describe("KeyringCredentialStore", () => {
  const store = new KeyringCredentialStore();

  beforeEach(() => {
    keyring.AsyncEntry.entries.clear();
    keyring.AsyncEntry.instances.length = 0;
    keyring.AsyncEntry.failure = null;
  });

  it("stores, reads, and deletes credentials through the OS keyring", async () => {
    await store.set("credential-1", "s3cret");

    expect(await store.get("credential-1")).toBe("s3cret");
    expect(await store.has("credential-1")).toBe(true);

    await store.delete("credential-1");

    expect(await store.get("credential-1")).toBeNull();
    expect(await store.has("credential-1")).toBe(false);
  });

  it("never uses the insecure Linux keyutils fallback", () => {
    void store.get("credential-2");

    expect(keyring.AsyncEntry.instances[0]).toMatchObject({
      service: CREDENTIAL_SERVICE_NAME,
      username: "credential-2",
      options: { linux: { store: "secret-service" } },
    });
  });

  it("maps keyring failures to an actionable, non-secret error", async () => {
    keyring.AsyncEntry.failure = new Error("org.freedesktop.Secret.Service not available");

    const error = await store.set("credential-3", "s3cret").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(CredentialStoreUnavailableError);
    expect((error as Error).message).toContain("Secret Service");
    expect((error as Error).message).not.toContain("s3cret");
  });

  it("reports missing passwords as absent when the keyring is unavailable", async () => {
    keyring.AsyncEntry.failure = new Error("keyring locked");

    expect(await store.has("credential-4")).toBe(false);
  });
});
