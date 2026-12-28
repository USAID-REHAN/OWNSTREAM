import { chooseMode, Desktop, ProcessInfo, ScreenMode, WindowInfo } from '../core/desktop';
import { INPUT_SIZE } from './remote-input';
import { tagged } from './windows-input';

const SNAPSHOT_PROCESSES = 2;
const QUERY_LIMITED = 0x1000;
const TERMINATE = 0x0001;
const WM_CLOSE = 0x0010;
const OWNER = 4;
const CLOAKED = 14;
const ROOT = 2;
const RESTORE = 9;
const NEAREST_MONITOR = 2;
const STYLE = -16;
const EX_STYLE = -20;
const CAPTION = 0x00c00000;
/** Title bar, sizing border, system menu and the two buttons next to it. */
const FRAME = CAPTION | 0x00040000 | 0x00080000 | 0x00020000 | 0x00010000;
const EX_FRAME = 0x00000001 | 0x00000200 | 0x00020000 | 0x00000100;
/** FRAMECHANGED, NOZORDER, NOOWNERZORDER, ASYNCWINDOWPOS: never waits for a game that is busy. */
const PLACE = 0x0020 | 0x0004 | 0x0200 | 0x4000;
const CURRENT_MODE = 0xffffffff;
/** Bits per pixel, width, height and frequency. */
const MODE_FIELDS = 0x00040000 | 0x00080000 | 0x00100000 | 0x00400000;
const CDS_TEST = 2;
/** Windows takes a mode set like this back by itself when the app ends, also after a crash. */
const CDS_FULLSCREEN = 4;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const emptyRect = (): Rect => ({ left: 0, top: 0, right: 0, bottom: 0 });

/** The real windows of this PC, through the Windows API. Create it once, and only on Windows. */
export function windowsDesktop(): Desktop {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only on Windows
  const koffi = require('koffi') as typeof import('koffi');
  const user = koffi.load('user32.dll');
  const kernel = koffi.load('kernel32.dll');
  const dwm = koffi.load('dwmapi.dll');

  koffi.struct('OsRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  koffi.struct('OsPoint', { x: 'int32', y: 'int32' });
  const Monitor = koffi.struct('OsMonitor', { size: 'uint32', whole: 'OsRect', work: 'OsRect', flags: 'uint32' });
  const Entry = koffi.struct('OsProcessEntry', {
    size: 'uint32',
    usage: 'uint32',
    pid: 'uint32',
    heap: 'uintptr_t',
    module: 'uint32',
    threads: 'uint32',
    parent: 'uint32',
    priority: 'int32',
    flags: 'uint32',
    name: 'char16[260]',
  });
  const Memory = koffi.struct('OsMemory', {
    size: 'uint32',
    load: 'uint32',
    totalPhysical: 'uint64',
    freePhysical: 'uint64',
    totalCommit: 'uint64',
    freeCommit: 'uint64',
    totalVirtual: 'uint64',
    freeVirtual: 'uint64',
    freeExtended: 'uint64',
  });
  const Mode = koffi.struct('OsMode', {
    device: 'char16[32]',
    version: 'uint16',
    driver: 'uint16',
    size: 'uint16',
    extra: 'uint16',
    fields: 'uint32',
    x: 'int32',
    y: 'int32',
    orientation: 'uint32',
    fixed: 'uint32',
    printer: 'int16[5]',
    form: 'char16[32]',
    logPixels: 'uint16',
    bits: 'uint32',
    width: 'uint32',
    height: 'uint32',
    display: 'uint32',
    hz: 'uint32',
    rest: 'uint32[8]',
  });
  koffi.proto('bool __stdcall OsEachWindow(intptr_t handle, intptr_t data)');

  const EnumWindows = user.func('bool __stdcall EnumWindows(OsEachWindow *each, intptr_t data)');
  const IsWindowVisible = user.func('bool __stdcall IsWindowVisible(intptr_t handle)');
  const IsIconic = user.func('bool __stdcall IsIconic(intptr_t handle)');
  const IsHungAppWindow = user.func('bool __stdcall IsHungAppWindow(intptr_t handle)');
  const GetWindow = user.func('intptr_t __stdcall GetWindow(intptr_t handle, uint32_t which)');
  const GetAncestor = user.func('intptr_t __stdcall GetAncestor(intptr_t handle, uint32_t which)');
  const GetWindowRect = user.func('bool __stdcall GetWindowRect(intptr_t handle, _Out_ OsRect *rect)');
  const GetWindowThreadProcessId = user.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t handle, _Out_ uint32_t *pid)');
  const GetForegroundWindow = user.func('intptr_t __stdcall GetForegroundWindow()');
  const SetForegroundWindow = user.func('bool __stdcall SetForegroundWindow(intptr_t handle)');
  const ShowWindowAsync = user.func('bool __stdcall ShowWindowAsync(intptr_t handle, int how)');
  const SendInput = user.func('uint32_t __stdcall SendInput(uint32_t count, const void *inputs, int size)');
  const GetCursorPos = user.func('bool __stdcall GetCursorPos(_Out_ OsPoint *point)');
  const SetCursorPos = user.func('bool __stdcall SetCursorPos(int x, int y)');
  const WindowFromPoint = user.func('intptr_t __stdcall WindowFromPoint(OsPoint point)');
  const MonitorFromWindow = user.func('intptr_t __stdcall MonitorFromWindow(intptr_t handle, uint32_t flags)');
  const GetMonitorInfo = user.func('bool __stdcall GetMonitorInfoW(intptr_t monitor, _Inout_ OsMonitor *info)');
  const GetWindowLong = user.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t handle, int index)');
  const SetWindowLong = user.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t handle, int index, intptr_t value)');
  const SetWindowPos = user.func('bool __stdcall SetWindowPos(intptr_t handle, intptr_t after, int x, int y, int width, int height, uint32_t flags)');
  const PostMessage = user.func('bool __stdcall PostMessageW(intptr_t handle, uint32_t message, uintptr_t first, intptr_t second)');
  const EnumDisplaySettings = user.func('bool __stdcall EnumDisplaySettingsW(const char16_t *device, uint32_t mode, _Inout_ OsMode *info)');
  const ChangeDisplaySettings = user.func('int32_t __stdcall ChangeDisplaySettingsExW(const char16_t *device, _In_ OsMode *mode, void *window, uint32_t flags, void *data)');
  const DwmGetWindowAttribute = dwm.func('int32_t __stdcall DwmGetWindowAttribute(intptr_t handle, uint32_t attribute, _Out_ uint32_t *value, uint32_t size)');
  const CreateSnapshot = kernel.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t flags, uint32_t pid)');
  const FirstProcess = kernel.func('bool __stdcall Process32FirstW(intptr_t snapshot, _Inout_ OsProcessEntry *entry)');
  const NextProcess = kernel.func('bool __stdcall Process32NextW(intptr_t snapshot, _Inout_ OsProcessEntry *entry)');
  const OpenProcess = kernel.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
  const QueryImageName = kernel.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, void *name, _Inout_ uint32_t *length)');
  const TerminateProcess = kernel.func('bool __stdcall TerminateProcess(intptr_t process, uint32_t code)');
  const CloseHandle = kernel.func('bool __stdcall CloseHandle(intptr_t handle)');
  const GlobalMemoryStatus = kernel.func('bool __stdcall GlobalMemoryStatusEx(_Inout_ OsMemory *memory)');

  /** Reading the path of a program needs three calls, so it is remembered as long as the program runs. */
  let paths = new Map<string, string | null>();
  let sizeChanged = false;

  function pathOf(pid: number): string | null {
    const program = OpenProcess(QUERY_LIMITED, false, pid) as number;
    if (!program) return null;
    try {
      const name = Buffer.alloc(2_048);
      const length = [name.length / 2];
      return QueryImageName(program, 0, name, length) ? name.toString('utf16le', 0, length[0] * 2) : null;
    } finally {
      CloseHandle(program);
    }
  }

  function pidOf(handle: number): number {
    const pid = [0];
    if (handle) GetWindowThreadProcessId(handle, pid);
    return pid[0];
  }

  function rectOf(handle: number): Rect | null {
    const rect = emptyRect();
    return GetWindowRect(handle, rect) ? rect : null;
  }

  /** Windows keeps hidden and "cloaked" windows around that nobody sees. */
  function isSeen(handle: number): boolean {
    if (!IsWindowVisible(handle) || GetWindow(handle, OWNER)) return false;
    const cloaked = [0];
    DwmGetWindowAttribute(handle, CLOAKED, cloaked, 4);
    return cloaked[0] === 0;
  }

  function readMode(index: number) {
    const raw = {
      ...{ device: '', version: 0, driver: 0, size: koffi.sizeof(Mode), extra: 0, fields: 0, x: 0, y: 0, orientation: 0, fixed: 0 },
      ...{ printer: [0, 0, 0, 0, 0], form: '', logPixels: 0, bits: 0, width: 0, height: 0, display: 0, hz: 0, rest: Array<number>(8).fill(0) },
    };
    return EnumDisplaySettings(null, index, raw) ? raw : null;
  }

  return {
    processes() {
      const snapshot = CreateSnapshot(SNAPSHOT_PROCESSES, 0) as number;
      if (snapshot === -1) return [];
      const found: ProcessInfo[] = [];
      const known = paths;
      paths = new Map();
      const entry = { size: koffi.sizeof(Entry), usage: 0, pid: 0, heap: 0, module: 0, threads: 0, parent: 0, priority: 0, flags: 0, name: '' };
      for (let more = FirstProcess(snapshot, entry) as boolean; more; more = NextProcess(snapshot, entry) as boolean) {
        const { pid, parent, name } = entry;
        const key = `${pid} ${parent} ${name}`;
        const path = known.get(key) ?? pathOf(pid);
        paths.set(key, path);
        found.push({ pid, parent, path });
      }
      CloseHandle(snapshot);
      return found;
    },

    windowsOf(pids) {
      const found: WindowInfo[] = [];
      if (!pids.size) return found;
      EnumWindows((handle: number) => {
        const pid = pidOf(handle);
        const rect = pids.has(pid) && isSeen(handle) ? rectOf(handle) : null;
        if (rect) found.push({ handle, pid, width: rect.right - rect.left, height: rect.bottom - rect.top, minimized: IsIconic(handle) as boolean });
        return true;
      }, 0);
      return found;
    },

    frontPid: () => pidOf(GetForegroundWindow() as number),

    pidUnderPointer() {
      const point = { x: 0, y: 0 };
      return GetCursorPos(point) ? pidOf(GetAncestor(WindowFromPoint(point), ROOT) as number) : 0;
    },

    focus(handle) {
      if (IsIconic(handle)) ShowWindowAsync(handle, RESTORE);
      // Windows only lets the program with the last input bring a window to the front. An empty input is enough.
      SendInput(1, tagged(Buffer.alloc(INPUT_SIZE)), INPUT_SIZE);
      SetForegroundWindow(handle);
      const rect = rectOf(handle);
      const point = { x: 0, y: 0 };
      if (!rect || !GetCursorPos(point)) return;
      const inside = point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom;
      if (!inside) SetCursorPos(Math.round((rect.left + rect.right) / 2), Math.round((rect.top + rect.bottom) / 2));
    },

    fill(handle) {
      const monitor = { size: koffi.sizeof(Monitor), whole: emptyRect(), work: emptyRect(), flags: 0 };
      const rect = IsHungAppWindow(handle) ? null : rectOf(handle);
      if (!rect || !GetMonitorInfo(MonitorFromWindow(handle, NEAREST_MONITOR), monitor)) return;
      const { left, top, right, bottom } = monitor.whole;
      const style = Number(GetWindowLong(handle, STYLE));
      const covers = rect.left <= left && rect.top <= top && rect.right >= right && rect.bottom >= bottom;
      if (covers && (style & CAPTION) !== CAPTION) return;
      SetWindowLong(handle, STYLE, style & ~FRAME);
      SetWindowLong(handle, EX_STYLE, Number(GetWindowLong(handle, EX_STYLE)) & ~EX_FRAME);
      SetWindowPos(handle, 0, left, top, right - left, bottom - top, PLACE);
    },

    // Post never waits for a game that is busy, Send would.
    askToClose: (handle) => void PostMessage(handle, WM_CLOSE, 0, 0),

    endProgram(pid) {
      const program = OpenProcess(TERMINATE, false, pid) as number;
      if (!program) return;
      TerminateProcess(program, 1);
      CloseHandle(program);
    },

    useSize(size) {
      const now = readMode(CURRENT_MODE);
      if (!now) return;
      const modes: (typeof now & ScreenMode)[] = [];
      for (let index = 0, mode = readMode(0); mode; mode = readMode(++index)) if (mode.bits === now.bits) modes.push(mode);
      const chosen = modes.find((mode) => mode === chooseMode(modes, now, size));
      if (!chosen) return;
      const wanted = { ...chosen, fields: MODE_FIELDS };
      if (ChangeDisplaySettings(null, wanted, null, CDS_TEST, null) !== 0) return;
      sizeChanged = ChangeDisplaySettings(null, wanted, null, CDS_FULLSCREEN, null) === 0;
    },

    restoreSize() {
      if (sizeChanged) ChangeDisplaySettings(null, null, null, 0, null);
      sizeChanged = false;
    },

    freeMemoryGb() {
      const memory = { size: koffi.sizeof(Memory), load: 0, totalPhysical: 0, freePhysical: 0, totalCommit: 0, freeCommit: 0, totalVirtual: 0, freeVirtual: 0, freeExtended: 0 };
      return GlobalMemoryStatus(memory) ? Number(memory.freeCommit) / 1024 ** 3 : Infinity;
    },
  };
}
