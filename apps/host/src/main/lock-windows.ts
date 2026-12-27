import { THEMES } from '@ownstream/look';
import { BrowserWindow, Display, ipcMain, screen } from 'electron';
import { ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';
import type { HostState } from '../core/host-state';
import type { LockScreen } from '../core/pc-lock';
import type { FromGuard, ToGuard } from '../lock/guard-messages';
import { LockIpc, LockPage } from '../lock/lock-api';

/** While somebody plays, the password field takes the keyboard from the game, so it goes away again when nobody types. */
const ASKING_MS = 10_000;
const GUARD_START_MS = 5_000;
const GUARD_AGAIN_MS = 300;
/** The padlock opens and the page fades before the windows go. */
const OPENING_MS = 700;
const NO_GUARD = 'Windows did not let the app take over the keyboard and mouse, so this PC was not locked. Restart the app and try again';

export interface LockWindowsParts {
  /** The folder with guard.js and the page. */
  files: string;
  state: () => HostState;
  unlock: (password: string) => Promise<string | null>;
  /** Brings a window to the front, also when another program is there. */
  focus: (handle: number) => void;
  onCovered: () => void;
  onOpened: () => void;
}

/**
 * Covers every screen of this PC and keeps its keyboard and mouse away from everything else. A game goes on under it
 * with the input of the website; the stream shows only the window of the game, never this one.
 */
export class LockWindows implements LockScreen {
  private windows: BrowserWindow[] = [];
  private guard: ChildProcess | null = null;
  private covering = false;
  private playing = false;
  private askingUntil = 0;
  private asking = true;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly parts: LockWindowsParts) {
    const isOurs = (sender: Electron.WebContents) => this.windows.some((window) => window.webContents === sender);
    ipcMain.on(LockIpc.Ready, (event) => {
      if (isOurs(event.sender)) event.sender.send(LockIpc.Page, this.page);
    });
    ipcMain.handle(LockIpc.Unlock, (event, password: unknown) => {
      return isOurs(event.sender) && typeof password === 'string' ? this.parts.unlock(password) : 'This command is not known';
    });
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
      screen.on(event as 'display-added', () => this.covering && this.place());
    }
  }

  /** The password field has the keyboard now, so nothing may give it to the game. */
  get hasKeyboard(): boolean {
    return this.covering && this.asking;
  }

  async cover(): Promise<string | null> {
    if (this.covering) return null;
    this.windows.forEach((window) => window.destroy());
    this.windows = [];
    this.playing = isPlaying(this.parts.state());
    this.askingUntil = 0;
    this.asking = !this.playing;
    if (!(await this.startGuard())) {
      this.stopGuard();
      return NO_GUARD;
    }
    this.covering = true;
    this.place();
    this.timer = setInterval(() => this.keep(), 1_000);
    this.parts.onCovered();
    return null;
  }

  uncover(): void {
    if (!this.covering) return;
    this.covering = false;
    if (this.timer) clearInterval(this.timer);
    this.stopGuard();
    this.show();
    const leaving = this.windows;
    for (const window of leaving) window.setIgnoreMouseEvents(true);
    setTimeout(() => {
      leaving.forEach((window) => !window.isDestroyed() && window.destroy());
      if (this.windows === leaving) this.windows = [];
    }, OPENING_MS);
    this.parts.onOpened();
  }

  /** Something about the PC changed, for example a game started or ended. */
  update(state: HostState): void {
    if (!this.covering) return;
    this.playing = isPlaying(state);
    this.apply();
  }

  private get page(): LockPage {
    const { device, preferences } = this.parts.state();
    return { ownerName: device.ownerName, theme: preferences.theme, playing: this.playing, asking: this.asking, open: !this.covering };
  }

  /** One window for each screen. The first is on the main screen and has the password field. */
  private place(): void {
    const displays = displaysMainFirst();
    this.windows.splice(displays.length).forEach((window) => window.destroy());
    displays.slice(this.windows.length).forEach((display) => this.windows.push(this.open(display, this.windows.length === 0)));
    this.fit();
    this.apply(true);
  }

  private fit(): void {
    displaysMainFirst().forEach(({ bounds }, i) => {
      const now = this.windows[i]?.getBounds();
      if (now && (['x', 'y', 'width', 'height'] as const).some((side) => now[side] !== bounds[side])) this.windows[i].setBounds(bounds);
    });
  }

  private open({ bounds }: Display, isMain: boolean): BrowserWindow {
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      skipTaskbar: true,
      title: 'Ownstream lock',
      backgroundColor: THEMES[this.parts.state().preferences.theme].base,
      webPreferences: { preload: join(this.parts.files, 'lock-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, devTools: false },
    });
    // Electron gives every window a menu with shortcuts, for example to reload it or to look inside.
    window.removeMenu();
    window.setAlwaysOnTop(true, 'screen-saver');
    window.on('close', (event) => event.preventDefault());
    const { webContents } = window;
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.on('before-input-event', (event, input) => isForbidden(input) && event.preventDefault());
    webContents.on('render-process-gone', () => !window.isDestroyed() && webContents.reload());
    void window.loadFile(join(this.parts.files, 'lock.html'), { hash: isMain ? 'main' : 'other' });
    // Shown at once: until the page is there, the empty window already hides everything.
    window.setBounds(bounds);
    window.showInactive();
    return window;
  }

  /** Decides who has the keyboard, and tells the guard and the pages. */
  private apply(changed = false): void {
    const asking = !this.playing || Date.now() < this.askingUntil;
    if (asking !== this.asking || changed) {
      this.asking = asking;
      for (const window of this.windows) {
        // A game under the lock gets the clicks of the website, so they have to go through.
        window.setIgnoreMouseEvents(!asking);
        window.setFocusable(asking);
        window.setSkipTaskbar(true);
      }
      this.tellGuard();
      if (asking) this.takeKeyboard();
      else this.windows[0]?.blur();
    }
    this.show();
  }

  private show(): void {
    for (const window of this.windows) if (!window.isDestroyed()) window.webContents.send(LockIpc.Page, this.page);
  }

  private keep(): void {
    this.fit();
    for (const window of this.windows) window.moveTop();
    this.apply();
  }

  private takeKeyboard(): void {
    const [main] = this.windows;
    if (!main) return;
    this.parts.focus(handleOf(main));
    main.focus();
  }

  // ---- The guard of the keyboard and mouse ---------------------------------------------------------

  private startGuard(): Promise<boolean> {
    return new Promise((resolve) => {
      const guard = fork(join(this.parts.files, 'guard.js'), [], { stdio: 'ignore', serialization: 'json' });
      this.guard = guard;
      const timer = setTimeout(() => resolve(false), GUARD_START_MS);
      const settle = (works: boolean) => {
        clearTimeout(timer);
        resolve(works);
      };
      guard.on('message', (message: FromGuard) => {
        if (guard !== this.guard) return;
        if (message === 'ready') {
          this.tellGuard();
          settle(true);
        }
        if (!this.covering) return;
        if (message === 'touched') {
          this.askingUntil = Date.now() + ASKING_MS;
          this.apply();
        }
        if (message === 'covered') {
          this.windows.forEach((window) => window.moveTop());
          this.takeKeyboard();
        }
      });
      guard.on('error', () => settle(false));
      guard.on('exit', () => {
        settle(false);
        if (guard !== this.guard) return;
        this.guard = null;
        // Nothing should end it. The windows still cover everything while a new one starts.
        if (this.covering) setTimeout(() => this.covering && !this.guard && void this.startGuard(), GUARD_AGAIN_MS);
      });
    });
  }

  private tellGuard(): void {
    const message: ToGuard = { mode: this.asking ? 'password' : 'play', windows: this.windows.map(handleOf) };
    if (this.guard?.connected) this.guard.send(message);
  }

  private stopGuard(): void {
    const { guard } = this;
    this.guard = null;
    guard?.kill();
  }
}

/** Keys that help to type a password. Everything else with Control does something to the window. */
const EDITING = ['a', 'c', 'v', 'x', 'z', 'backspace', 'delete', 'arrowleft', 'arrowright', 'home', 'end', 'control', 'shift'];
/** AltGr arrives as Control and Alt together, and some keyboards need it for signs like @. */
const isForbidden = ({ key, control, alt }: Electron.Input) => /^F\d+$/.test(key) || (control && !alt && !EDITING.includes(key.toLowerCase()));

function displaysMainFirst(): Display[] {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter(({ id }) => id !== main.id)];
}

const isPlaying = ({ session }: HostState) => session !== null && session.status !== 'asking';
const handleOf = (window: BrowserWindow) => Number(window.getNativeWindowHandle().readBigUInt64LE());
