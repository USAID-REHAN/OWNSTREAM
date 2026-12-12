import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { TokenVault } from './core/token-vault';

// These two keep the token unprotected. They are only for automated tests: the installed app uses
// src/main/safe-storage-vault.ts, and this file is not part of its bundle.

/** Forgets the token when the process ends. */
export class MemoryVault implements TokenVault {
  available = true;

  constructor(public token: string | null = null) {}

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async load(): Promise<string | null> {
    return this.token;
  }

  async save(token: string): Promise<void> {
    this.token = token;
  }

  async clear(): Promise<void> {
    this.token = null;
  }
}

/** Saves the token as plain text, so a test can restart the host and stay paired. */
export class PlainFileVault implements TokenVault {
  constructor(private readonly file: string) {}

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async load(): Promise<string | null> {
    return readFile(this.file, 'utf8').then((text) => text.trim() || null, () => null);
  }

  async save(token: string): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, token, { encoding: 'utf8', mode: 0o600 });
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
