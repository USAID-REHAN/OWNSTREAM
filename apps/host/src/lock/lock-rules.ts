// Decides what the keyboard and mouse of a locked PC may still do. Only numbers go in and out, so it can be tested
// without Windows. The guard (guard.ts) asks it for every single key and mouse event.

/**
 * play: a game runs under the lock, so everything typed at the PC would reach it. Nothing from the PC passes.
 * password: the password field has the keyboard. Normal keys pass, but only while the lock itself is in front.
 */
export type GuardMode = 'play' | 'password';

/** Marks the input that comes from the website. Everything else was made at this PC, also by another program. */
export const WEBSITE_INPUT = 0x4f574e53;

export interface Surroundings {
  mode: GuardMode;
  alt: () => boolean;
  control: () => boolean;
  /** The window with the keyboard belongs to the lock. */
  lockInFront: () => boolean;
  /** The window under the pointer belongs to the lock. */
  lockUnderPointer: () => boolean;
}

const WINDOWS_KEYS = [0x5b, 0x5c];
/** Tab, Escape, Space and F4 switch, close or open windows together with Alt. */
const WITH_ALT = [0x09, 0x1b, 0x20, 0x73];
const ESCAPE = 0x1b;
const SLEEP = 0x5f;
/** Keys of the browser, mail, media player and calculator. The three for the volume are between them and may stay. */
const isAppKey = (key: number) => key >= 0xa6 && key <= 0xb7 && !(key >= 0xad && key <= 0xaf);

const WM_KEYUP = 0x0101;
const WM_SYSKEYUP = 0x0105;
const WM_MOUSEMOVE = 0x0200;
/** The message for letting go of a mouse button, and the one for pressing it. */
const BUTTON_UPS = new Map([
  [0x0202, 0x0201],
  [0x0205, 0x0204],
  [0x0208, 0x0207],
  [0x020c, 0x020b],
]);

export class LockRules {
  /** Keys and buttons whose press was kept back. Their release is kept back too; every other release passes. */
  private readonly keptBack = new Set<string>();

  /** True when the event may go on to Windows. */
  key(message: number, key: number, tag: number, around: Surroundings): boolean {
    if (tag === WEBSITE_INPUT) return true;
    if (message === WM_KEYUP || message === WM_SYSKEYUP) return !this.keptBack.delete(`key ${key}`);
    return this.press(`key ${key}`, around.mode === 'password' && !isShortcut(key, around) && around.lockInFront());
  }

  mouse(message: number, tag: number, around: Surroundings): boolean {
    if (tag === WEBSITE_INPUT) return true;
    if (message === WM_MOUSEMOVE) return around.mode === 'password';
    const press = BUTTON_UPS.get(message);
    if (press !== undefined) return !this.keptBack.delete(`button ${press}`);
    return this.press(`button ${message}`, around.mode === 'password' && around.lockUnderPointer());
  }

  private press(what: string, passes: boolean): boolean {
    if (passes) this.keptBack.delete(what);
    else this.keptBack.add(what);
    return passes;
  }
}

/** The keyboard belongs to a window that does not give it back for this long: then Windows itself has to lock. */
const STUBBORN_MS = 3_000;

export interface FrontWindow {
  /** 0 while Windows shows its own lock screen or the screen after Ctrl+Alt+Del. */
  handle: number;
  isLock: boolean;
  isTaskManager: boolean;
}

/**
 * Ctrl+Alt+Del cannot be kept back, and the Task Manager behind it could end the app and with it the lock. Then the lock
 * of Windows takes over, which asks for the password of Windows.
 */
export class LastResort {
  private other = { handle: 0, since: 0, answered: false };

  /** True when Windows has to lock now. Only once for the same window, or its owner could never get rid of it. */
  isNeeded({ handle, isLock, isTaskManager }: FrontWindow, mode: GuardMode, now: number): boolean {
    if (handle === 0) return false;
    if (isLock) {
      this.other = { handle: 0, since: 0, answered: false };
      return false;
    }
    if (handle !== this.other.handle) this.other = { handle, since: now, answered: false };
    // A game may be in front as long as it likes. The time counts from when the password field wants the keyboard.
    if (mode === 'play') this.other.since = now;
    if (this.other.answered || !(isTaskManager || (mode === 'password' && now - this.other.since >= STUBBORN_MS))) return false;
    this.other.answered = true;
    return true;
  }
}

function isShortcut(key: number, { alt, control }: Surroundings): boolean {
  if (WINDOWS_KEYS.includes(key) || key === SLEEP || isAppKey(key)) return true;
  return (WITH_ALT.includes(key) && alt()) || (key === ESCAPE && control());
}
