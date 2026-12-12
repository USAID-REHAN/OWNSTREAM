import { safeStorage } from 'electron';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { TokenVault } from '../core/token-vault';

/**
 * Keeps the device token encrypted with Windows (DPAPI, through Electron's safeStorage): only this
 * Windows user can read it. If Windows cannot encrypt, saving fails; plain text is never written.
 */
export class SafeStorageVault implements TokenVault {
  constructor(private readonly file: string) {}

  isAvailable(): Promise<boolean> {
    return safeStorage.isAsyncEncryptionAvailable();
  }

  async load(): Promise<string | null> {
    let encrypted: Buffer;
    try {
      encrypted = await readFile(this.file);
    } catch {
      return null;
    }
    // Fails when the file came from another PC or Windows user, or when the PC lost power within the
    // first seconds after the very first start: Chromium saves its key a little later than we save ours.
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted);
    if (shouldReEncrypt) await this.save(result).catch(() => undefined);
    return result || null;
  }

  async save(token: string): Promise<void> {
    if (!(await this.isAvailable())) throw new Error('Windows cannot encrypt the device token right now');
    const encrypted = await safeStorage.encryptStringAsync(token);
    await mkdir(dirname(this.file), { recursive: true });
    const temporary = `${this.file}.new`;
    await writeFile(temporary, encrypted);
    await rename(temporary, this.file);
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
