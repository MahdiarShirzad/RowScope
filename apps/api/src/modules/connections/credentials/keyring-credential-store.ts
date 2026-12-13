import { Injectable } from "@nestjs/common";
import { AsyncEntry } from "@napi-rs/keyring";

import {
  CREDENTIAL_SERVICE_NAME,
  CredentialStoreUnavailableError,
  type CredentialStore,
} from "./credential-store.js";

/**
 * Secret Service backed credential store. Pin the Linux backend to
 * `secret-service` so the OS keyring is never silently replaced by the kernel
 * keyutils store, which would be an insecure fallback for a desktop app.
 */
@Injectable()
export class KeyringCredentialStore implements CredentialStore {
  async set(credentialId: string, password: string): Promise<void> {
    await this.#run(credentialId, (entry) => entry.setPassword(password));
  }

  async get(credentialId: string): Promise<string | null> {
    return this.#run(credentialId, (entry) => entry.getPassword());
  }

  async delete(credentialId: string): Promise<void> {
    await this.#run(credentialId, async (entry) => {
      await entry.deletePassword();
    });
  }

  async has(credentialId: string): Promise<boolean> {
    try {
      return (await this.get(credentialId)) !== null;
    } catch {
      // Listing saved connections must not fail just because the keyring is
      // locked or unavailable; write operations surface the actionable error.
      return false;
    }
  }

  #entry(credentialId: string): AsyncEntry {
    return new AsyncEntry(CREDENTIAL_SERVICE_NAME, credentialId, {
      linux: { store: "secret-service" },
    });
  }

  async #run<T>(credentialId: string, operation: (entry: AsyncEntry) => Promise<T>): Promise<T> {
    try {
      return await operation(this.#entry(credentialId));
    } catch (error) {
      if (error instanceof CredentialStoreUnavailableError) {
        throw error;
      }

      throw new CredentialStoreUnavailableError({ cause: error });
    }
  }
}
