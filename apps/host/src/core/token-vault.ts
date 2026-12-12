/**
 * Keeps the device token between restarts. The Electron app encrypts it with Windows (safeStorage);
 * the core only knows this interface, so it never decides how or where the token is saved.
 */
export interface TokenVault {
  /** False when this PC cannot keep the token safely. Checked before pairing, because the token is sent only once. */
  isAvailable(): Promise<boolean>;
  /** Null when nothing is saved. Fails when something is saved but cannot be read. */
  load(): Promise<string | null>;
  save(token: string): Promise<void>;
  clear(): Promise<void>;
}
