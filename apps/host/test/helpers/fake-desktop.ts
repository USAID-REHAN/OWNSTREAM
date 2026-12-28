import type { Desktop, ProcessInfo, ScreenSize, WindowInfo } from '../../src/core/desktop';

/** A PC without real windows. Tests open and close programs and windows by changing the two lists. */
export class FakeDesktop implements Desktop {
  programs: ProcessInfo[] = [{ pid: 4, parent: 0, path: 'C:\\Windows\\explorer.exe' }];
  windows: WindowInfo[] = [];
  front = 4;
  underPointer = 4;
  free = 20;
  readonly calls: string[] = [];
  /** Programs that ignore the request to close, as a game with an open question does. */
  readonly stubborn = new Set<number>();
  /** Programs that Windows does not let this app end. */
  readonly untouchable = new Set<number>();

  start(pid: number, parent: number, path: string | null): void {
    this.programs.push({ pid, parent, path });
  }

  end(pid: number): void {
    this.programs = this.programs.filter((program) => program.pid !== pid);
    this.windows = this.windows.filter((window) => window.pid !== pid);
  }

  open(handle: number, pid: number, width = 1280, height = 768): WindowInfo {
    const window = { handle, pid, width, height, minimized: false };
    this.windows.push(window);
    return window;
  }

  processes = () => this.programs;
  windowsOf = (pids: ReadonlySet<number>) => this.windows.filter(({ pid }) => pids.has(pid));
  frontPid = () => this.front;
  pidUnderPointer = () => this.underPointer;
  freeMemoryGb = () => this.free;
  focus = (handle: number) => void this.calls.push(`focus ${handle}`);
  fill = (handle: number) => void this.calls.push(`fill ${handle}`);
  useSize = ({ width, height }: ScreenSize) => void this.calls.push(`size ${width}x${height}`);
  restoreSize = () => void this.calls.push('size back');
  askToClose = (handle: number) => {
    this.calls.push(`close ${handle}`);
    const pid = this.windows.find((window) => window.handle === handle)?.pid;
    if (pid !== undefined && !this.stubborn.has(pid)) this.end(pid);
  };
  endProgram = (pid: number) => {
    this.calls.push(`force ${pid}`);
    if (!this.untouchable.has(pid)) this.end(pid);
  };
}
