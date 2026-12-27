import type { Shown } from '@ownstream/shared';
import { win32 } from 'node:path';
import type { Desktop, ProcessInfo, WindowInfo } from './desktop';

/** The window of the game, and every program that belongs to the game. */
export interface GameWindow {
  handle: number;
  pid: number;
  pids: ReadonlySet<number>;
}

/** What the browser may see at this moment. */
export interface Picture {
  shown: Shown;
  /** Null while the game has no window. */
  window: GameWindow | null;
  /** Set when the PC is short of memory. */
  freeGb?: number;
}

export interface GameWatchOptions {
  /** Spread the window of the game over the screen. */
  fill: boolean;
  /** True for a program in a folder of games. */
  isGame(path: string): boolean;
  onPicture(picture: Picture): void;
  onClosed(reason: string): void;
  tickMs?: number;
}

const TICK_MS = 1_000;
/** A launcher that hands over to the game leaves a gap without any program. */
const GONE_TICKS = 5;
const GONE_BEFORE_WINDOW_TICKS = 20;
/** Some games leave a helper program behind that never ends. */
const NO_WINDOW_TICKS = 90;
/** Steam and Epic may update the game first. */
const FIRST_WINDOW_TICKS = 300;

/** Smaller windows are tray helpers and splash pictures without any use. */
const MIN_WIDTH = 200;
const MIN_HEIGHT = 150;
/** A window that is stretched has to be a game, and has to have finished opening. */
const GAME_WIDTH = 640;
const GAME_HEIGHT = 480;
const SETTLED_TICKS = 3;
const FILL_EVERY_TICKS = 3;
const MAX_FILLS = 5;
const NOT_THE_GAME = /launcher|setup|install|crash|report|redist|updater|anticheat|anti-cheat/i;

/** Below this a big game probably does not start. */
const LITTLE_GB = 6;
/** Below this Windows may close the game at any moment. */
const NO_MEMORY_GB = 1.5;

/**
 * Follows one game from its start to its end: finds its window, also when a launcher opens the real game, and
 * notices when it was closed. Programs belong to the game when they lie in its folder, or when the game started them
 * and they are a game too. A browser that a game opens is not. Nothing else is ever shown to the browser.
 */
export class GameWatch {
  private readonly before: ReadonlySet<number>;
  private timer: NodeJS.Timeout | null = null;
  private root: number | null = null;
  private shell = false;
  private folder: string | null = null;
  private pids: ReadonlySet<number> = new Set();
  private paths = new Map<number, string | null>();
  private current: WindowInfo | null = null;
  private seen = false;
  private ticks = 0;
  private withoutProgram = 0;
  private withoutWindow = 0;
  private windowTicks = 0;
  private fills = 0;
  private readonly memory: number[] = [];
  private last = '';

  /** Has to be created before the game is started, so that programs which already run are known. */
  constructor(
    private readonly desktop: Desktop,
    private readonly options: GameWatchOptions,
  ) {
    this.before = new Set(desktop.processes().map(({ pid }) => pid));
  }

  /**
   * The game was started: root is the program the app started itself, folder the place the game is installed in.
   * With shell the root is the command line of Windows, which only starts the game.
   */
  follow({ root, folder, shell = false }: { root: number | null; folder: string | null; shell?: boolean }): void {
    this.root = root;
    this.shell = shell;
    this.folder = folder && isGameFolder(folder) ? `${win32.normalize(folder).replace(/\\+$/, '').toLowerCase()}\\` : null;
    this.timer = setInterval(() => this.look(), this.options.tickMs ?? TICK_MS);
    this.look();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private look(): void {
    this.ticks += 1;
    this.pids = this.programs(this.desktop.processes());
    const window = this.pick(this.desktop.windowsOf(this.pids));
    this.memory.push(this.desktop.freeMemoryGb());
    if (this.memory.length > 10) this.memory.shift();

    this.withoutProgram = this.pids.size ? 0 : this.withoutProgram + 1;
    this.withoutWindow = window ? 0 : this.withoutWindow + 1;
    const reason = this.closedBecause();
    if (reason) {
      this.stop();
      return this.options.onClosed(reason);
    }
    this.use(window);
    this.tell();
  }

  private programs(processes: ProcessInfo[]): ReadonlySet<number> {
    this.paths = new Map(processes.map(({ pid, path }) => [pid, path]));
    const parents = new Map(processes.map(({ pid, parent }) => [pid, parent]));
    const startedByUs = (pid: number): boolean => {
      // Windows reuses the numbers of old programs, so a circle is possible.
      for (let at = pid, steps = 0; steps < 20; steps++) {
        if (at === this.root) return true;
        const parent = parents.get(at);
        if (parent === undefined) return false;
        at = parent;
      }
      return false;
    };
    const belongs = ({ pid, path }: ProcessInfo): boolean => {
      if (pid === process.pid) return false;
      if (this.folder !== null && path?.toLowerCase().startsWith(this.folder)) return true;
      if (this.root === null || this.before.has(pid) || !startedByUs(pid)) return false;
      // The root was checked before it was started.
      return pid === this.root ? !this.shell : path !== null && this.options.isGame(path);
    };
    return new Set(processes.filter(belongs).map(({ pid }) => pid));
  }

  /** The biggest window. A minimised game stays the game. */
  private pick(windows: WindowInfo[]): WindowInfo | null {
    const same = windows.find(({ handle }) => handle === this.current?.handle);
    const usable = windows.filter((window) => !window.minimized && window.width >= MIN_WIDTH && window.height >= MIN_HEIGHT);
    const area = ({ width, height }: WindowInfo) => width * height;
    const biggest = usable.reduce<WindowInfo | null>((best, window) => (best && area(best) >= area(window) ? best : window), null);
    if (same && usable.includes(same) && biggest && area(biggest) <= area(same)) return same;
    return biggest ?? same ?? windows.find(({ minimized }) => minimized) ?? null;
  }

  private use(window: WindowInfo | null): void {
    const isNew = window !== null && window.handle !== this.current?.handle;
    this.current = window;
    if (!window) return;
    this.seen = true;
    if (isNew) {
      this.windowTicks = this.fills = 0;
      this.desktop.focus(window.handle);
    }
    this.windowTicks += 1;
    const settled = this.windowTicks >= SETTLED_TICKS && (this.windowTicks - SETTLED_TICKS) % FILL_EVERY_TICKS === 0;
    if (!this.options.fill || !settled || this.fills >= MAX_FILLS || window.minimized || window.width < GAME_WIDTH || window.height < GAME_HEIGHT) return;
    if (NOT_THE_GAME.test(win32.basename(this.paths.get(window.pid) ?? ''))) return;
    this.fills += 1;
    this.desktop.fill(window.handle);
  }

  private closedBecause(): string | null {
    if (this.seen) {
      if (this.withoutProgram < GONE_TICKS && this.withoutWindow < NO_WINDOW_TICKS) return null;
      const lowest = Math.min(...this.memory);
      if (lowest < NO_MEMORY_GB) {
        return `the game was closed while the PC had almost no memory left (${lowest.toFixed(1)} GB). Close other programs on the PC and play again`;
      }
      return 'the game was closed';
    }
    if (this.root !== null && this.withoutProgram >= GONE_BEFORE_WINDOW_TICKS) return 'the game closed again before its window opened';
    return this.ticks >= FIRST_WINDOW_TICKS ? 'the game did not open a window within 5 minutes' : null;
  }

  /** Reports only what changed. */
  private tell(): void {
    const { current, pids } = this;
    const shown: Shown = current === null ? 'starting' : current.minimized ? 'hidden' : 'game';
    const free = this.memory.at(-1)!;
    const freeGb = free < (shown === 'starting' ? LITTLE_GB : NO_MEMORY_GB) ? Math.round(free * 2) / 2 : undefined;
    const key = [shown, current?.handle, freeGb, ...pids].join(' ');
    if (key === this.last) return;
    this.last = key;
    this.options.onPicture({ shown, window: current && { handle: current.handle, pid: current.pid, pids }, ...(freeGb === undefined ? {} : { freeGb }) });
  }
}

/** A game can be saved from anywhere. Every program in Windows or on the desktop must not count as that game. */
export function isGameFolder(folder: string): boolean {
  const parts = win32.normalize(folder).replace(/\\+$/, '').split('\\');
  if (!/^[A-Za-z]:$/.test(parts[0]) || parts.length < 2) return false;
  if (/^windows$/i.test(parts[1])) return false;
  return !/^(program files( \(x86\))?|programdata|users|desktop|downloads|documents|games|common|steamapps|epic games|appdata|local|roaming|programs)$/i.test(parts.at(-1)!);
}
