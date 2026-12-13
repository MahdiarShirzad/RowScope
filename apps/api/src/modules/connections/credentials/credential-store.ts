/**
 * Credential storage is abstracted so RowScope can adopt another OS keychain
 * later without touching the connection service. Implementations must never
 * fall back to plaintext storage.
 */
export interface CredentialStore {
  /** Store or replace the password for a credential id. */
  set(credentialId: string, password: string): Promise<void>;
  /** Return the stored password, or null when no entry exists. */
  get(credentialId: string): Promise<string | null>;
  /** Remove the stored password. Missing entries are treated as success. */
  delete(credentialId: string): Promise<void>;
  /** Report whether a password exists without exposing it. */
  has(credentialId: string): Promise<boolean>;
}

export const CREDENTIAL_STORE = Symbol("CREDENTIAL_STORE");

export const CREDENTIAL_SERVICE_NAME = "RowScope";

const CREDENTIAL_STORE_UNAVAILABLE_MESSAGE =
  "RowScope could not access the system credential store. On Linux, a running " +
  "Secret Service provider such as GNOME Keyring or KWallet is required " +
  "(for example `gnome-keyring-daemon` with a logged-in desktop session). " +
  "Start or unlock it, then try again. Passwords are never written to plain files.";

/**
 * Raised when the OS keychain is unavailable or rejects an operation. The
 * message is safe to return to the client; the underlying cause is retained for
 * diagnostics only.
 */
export class CredentialStoreUnavailableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super(CREDENTIAL_STORE_UNAVAILABLE_MESSAGE, options);
    this.name = "CredentialStoreUnavailableError";
  }
}
