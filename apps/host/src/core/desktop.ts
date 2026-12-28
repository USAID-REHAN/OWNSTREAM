/** What the app asks Windows about programs and windows, and what it does with the window of a game. */
export interface Desktop {
  processes(): ProcessInfo[];
  /** The visible windows of these programs. */
  windowsOf(pids: ReadonlySet<number>): WindowInfo[];
  /** The program whose window gets the keyboard now. */
  frontPid(): number;
  /** The program whose window is under the mouse pointer. */
  pidUnderPointer(): number;
  /** Brings a window to the front, also a minimised one, and moves the pointer into it. */
  focus(handle: number): void;
  /** Takes the frame off a window and spreads it over the whole screen. Does nothing when it already fills it. */
  fill(handle: number): void;
  /** Asks a window to close, as a click on its X does. The program may still ask something, or refuse. */
  askToClose(handle: number): void;
  /** Ends this one program at once, and none that it started. What it did not save is lost. */
  endProgram(pid: number): void;
  /** Gives the screen a size that fits into this one, until restoreSize() or the end of this app. */
  useSize(size: ScreenSize): void;
  restoreSize(): void;
  /** Memory that Windows can still hand out, in GB. A program that asks for more is closed. */
  freeMemoryGb(): number;
}

export interface ProcessInfo {
  pid: number;
  parent: number;
  /** Null when Windows does not tell. */
  path: string | null;
}

export interface WindowInfo {
  handle: number;
  pid: number;
  width: number;
  height: number;
  minimized: boolean;
}

export interface ScreenSize {
  width: number;
  height: number;
}

export interface ScreenMode extends ScreenSize {
  hz: number;
}

/**
 * The biggest mode that fits into the wanted size, in the shape of the screen when there is one. Null when
 * the screen is already small enough.
 */
export function chooseMode(modes: readonly ScreenMode[], now: ScreenMode, wanted: ScreenSize): ScreenMode | null {
  if (now.width <= wanted.width && now.height <= wanted.height) return null;
  const sameShape = (mode: ScreenSize) => Math.abs(mode.width / mode.height - now.width / now.height) < 0.01;
  const fitting = modes.filter((mode) => mode.width <= wanted.width && mode.height <= wanted.height && mode.hz <= now.hz);
  const area = ({ width, height }: ScreenSize) => width * height;
  const [best] = fitting.sort((a, b) => Number(sameShape(b)) - Number(sameShape(a)) || area(b) - area(a) || b.hz - a.hz);
  return best ?? null;
}
