import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { ApiError } from './server-api';
import type { TokenVault } from './token-vault';

/** What covers the screens and keeps the keyboard and mouse of this PC away from everything else. */
export interface LockScreen {
  /** Returns a problem in plain words when this PC cannot be locked now. Then nothing is covered. */
  cover(): Promise<string | null>;
  uncover(): void;
}

export interface LockView {
  /** False where nothing can cover the screen, as in the app without its window. */
  available: boolean;
  /** The app knows the password already, so locking does not ask for it. */
  ready: boolean;
  locked: boolean;
}

export interface PcLockDeps {
  screen: LockScreen | null;
  /** Keeps a hash of the password, encrypted by Windows, so the PC can also be unlocked without the internet. */
  vault: TokenVault;
  /** Asks the server whether this is the password of the account. Fails when it cannot tell. */
  isPassword: (password: string, signal?: AbortSignal) => Promise<boolean>;
  remember: (locked: boolean) => void;
  onChange: () => void;
  log: (text: string) => void;
  now?: () => number;
  serverTimeoutMs?: number;
}

const SERVER_TIMEOUT_MS = 10_000;
/** So many wrong passwords are free. After that every one costs time, up to the longest wait. */
const FREE_TRIES = 5;
const FIRST_WAIT_MS = 15_000;
const LONGEST_WAIT_MS = 5 * 60_000;
export const WRONG_PASSWORD = 'This password is not right';

/**
 * Locks this PC while the website goes on using it. Only the password of the account opens it again. The password
 * itself is never kept, shown in the state or written to the activity list.
 */
export class PcLock {
  private hash: string | null = null;
  private isLocked = false;
  private wrong = 0;
  private waitUntil = 0;
  private busy = false;

  constructor(private readonly deps: PcLockDeps) {}

  get view(): LockView {
    return { available: this.deps.screen !== null, ready: this.hash !== null, locked: this.isLocked };
  }

  get locked(): boolean {
    return this.isLocked;
  }

  /** At the start of the app. A PC that was locked when the app ended is locked again. */
  async start(wasLocked: boolean): Promise<void> {
    this.hash = await this.deps.vault.load().catch(() => null);
    if (!wasLocked) return;
    // Without the hash only the server could open the lock again, and it may be out of reach.
    const problem = this.hash ? await this.cover() : 'the saved password could not be read';
    if (problem) {
      this.deps.remember(false);
      this.deps.log(`This PC could not be locked again: ${problem}`);
    }
  }

  /** password is needed the first time only. Returns a problem in plain words, or null. */
  lock(password: string | null): Promise<string | null> {
    return this.oneAtATime(async () => {
      if (this.isLocked) return null;
      if (!this.deps.screen) return 'This PC cannot be locked here';
      if (!this.hash) {
        if (password === null) return 'Enter the password of your account first';
        const problem = await this.learn(password);
        if (problem) return problem;
      }
      return this.cover();
    });
  }

  unlock(password: string): Promise<string | null> {
    return this.oneAtATime(async () => {
      if (!this.isLocked) return null;
      const seconds = Math.ceil((this.waitUntil - this.now()) / 1000);
      if (seconds > 0) return `Too many wrong passwords. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
      if (this.hash && (await matches(password, this.hash))) {
        this.open('This PC was unlocked');
        void this.forgetOldPassword(password);
        return null;
      }
      // The password may have been changed on the website since.
      const answer = await this.askServer(password).catch(() => null);
      if (!this.isLocked) return null;
      if (answer === true) {
        await this.keep(password).catch(() => undefined);
        this.open('This PC was unlocked');
        return null;
      }
      this.wrong += 1;
      if (this.wrong >= FREE_TRIES) this.waitUntil = this.now() + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (this.wrong - FREE_TRIES));
      if (this.wrong === FREE_TRIES) this.deps.log('Somebody entered a wrong password five times at the locked PC');
      return answer === null ? `${WRONG_PASSWORD}. A password you changed lately works only with internet` : WRONG_PASSWORD;
    });
  }

  /** The PC left the account, so its password counts no more. This is also the way out for somebody who forgot it. */
  async forget(): Promise<void> {
    this.hash = null;
    if (this.isLocked) this.open('This PC was unlocked, because it was unpaired');
    await this.deps.vault.clear().catch(() => undefined);
  }

  private async cover(): Promise<string | null> {
    const problem = await this.deps.screen!.cover().catch(() => 'The lock could not be started');
    if (problem) return problem;
    if (!this.hash) {
      // Unpaired in this very moment, so no password could open the lock.
      this.deps.screen!.uncover();
      return 'This PC is not paired any more';
    }
    this.isLocked = true;
    this.wrong = 0;
    this.waitUntil = 0;
    this.deps.remember(true);
    this.deps.log('This PC was locked');
    this.deps.onChange();
    return null;
  }

  private open(text: string): void {
    this.isLocked = false;
    this.deps.screen?.uncover();
    this.deps.remember(false);
    this.deps.log(text);
    this.deps.onChange();
  }

  /** The first time: only a password the server knows is taken, or nobody could unlock this PC again. */
  private async learn(password: string): Promise<string | null> {
    let correct: boolean;
    try {
      correct = await this.deps.isPassword(password);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) return 'Too many tries. Wait a minute and try again';
      return 'The server has to check your password the first time, and it did not answer. Try again in a minute';
    }
    if (!correct) return WRONG_PASSWORD;
    try {
      await this.keep(password);
    } catch {
      return 'Windows cannot keep the password safely right now. Restart the app and try again';
    }
    this.deps.onChange();
    return null;
  }

  private async keep(password: string): Promise<void> {
    const hash = await hashOf(password);
    await this.deps.vault.save(hash);
    this.hash = hash;
  }

  /** Whoever knows only an old password gets in with it once more at most. */
  private async forgetOldPassword(password: string): Promise<void> {
    if ((await this.askServer(password).catch(() => null)) !== false || this.isLocked) return;
    this.hash = null;
    await this.deps.vault.clear().catch(() => undefined);
    this.deps.onChange();
  }

  private askServer(password: string): Promise<boolean> {
    return this.deps.isPassword(password, AbortSignal.timeout(this.deps.serverTimeoutMs ?? SERVER_TIMEOUT_MS));
  }

  private async oneAtATime(work: () => Promise<string | null>): Promise<string | null> {
    if (this.busy) return 'One moment, the last password is still being checked';
    this.busy = true;
    try {
      return await work();
    } finally {
      this.busy = false;
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}

const KEY_BYTES = 32;
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize(), salt, KEY_BYTES, COST, (err, key) => (err ? reject(err) : resolve(key))));

async function hashOf(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`;
}

async function matches(password: string, hash: string): Promise<boolean> {
  const [salt, key] = hash.split(':').map((part) => Buffer.from(part, 'base64'));
  return key?.length === KEY_BYTES && timingSafeEqual(await derive(password, salt), key);
}
