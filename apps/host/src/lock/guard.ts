// Keeps the keyboard and mouse of a locked PC away from everything but the lock. It runs as a small program of its own:
// Windows asks it about every single event and drops it without a word when an answer takes too long, so nothing
// else may keep it busy. When it ends, however that happens, Windows gives the keyboard and mouse back.
import type { FromGuard, ToGuard } from './guard-messages';
import { GuardMode, LastResort, LockRules, Surroundings, WEBSITE_INPUT } from './lock-rules';

const WH_KEYBOARD_LL = 13;
const WH_MOUSE_LL = 14;
const WM_MOUSEMOVE = 0x0200;
const VK_CONTROL = 0x11;
const VK_ALT = 0x12;
const ROOT = 2;
const CLOAKED = 14;
const QS_ALLINPUT = 0x04ff;
const REMOVE = 1;
/** Where the fields are in what Windows hands over: KBDLLHOOKSTRUCT and MSLLHOOKSTRUCT. */
const KEY = { code: 0, extra: 16 };
const MOUSE = { x: 0, y: 4, extra: 24 };
const EVENT_BYTES = 32;

const LONGEST_WAIT_MS = 50;
const LOOK_EVERY_MS = 250;
const TOUCHED_EVERY_MS = 500;
/** Windows drops a slow hook without telling, so it is set again now and then. */
const RENEW_EVERY_MS = 5_000;

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the same native library as in the app
const koffi = require('koffi') as typeof import('koffi');
const user = koffi.load('user32.dll');
const kernel = koffi.load('kernel32.dll');
koffi.struct('GuardPoint', { x: 'int32', y: 'int32' });
const Hook = koffi.proto('intptr_t __stdcall GuardHook(int code, uintptr_t message, intptr_t event)');
const SetHook = user.func('intptr_t __stdcall SetWindowsHookExW(int id, GuardHook *call, intptr_t module, uint32_t thread)');
const RemoveHook = user.func('bool __stdcall UnhookWindowsHookEx(intptr_t hook)');
const NextHook = user.func('intptr_t __stdcall CallNextHookEx(intptr_t hook, int code, uintptr_t message, intptr_t event)');
const PeekMessage = user.func('bool __stdcall PeekMessageW(_Out_ uint8_t *message, intptr_t window, uint32_t first, uint32_t last, uint32_t remove)');
const WaitForInput = user.func('uint32_t __stdcall MsgWaitForMultipleObjects(uint32_t count, void *handles, bool all, uint32_t ms, uint32_t mask)');
const KeyState = user.func('int16_t __stdcall GetAsyncKeyState(int key)');
const FrontWindow = user.func('intptr_t __stdcall GetForegroundWindow()');
const WindowFromPoint = user.func('intptr_t __stdcall WindowFromPoint(GuardPoint point)');
const GetAncestor = user.func('intptr_t __stdcall GetAncestor(intptr_t window, uint32_t which)');
const ClassName = user.func('int __stdcall GetClassNameW(intptr_t window, _Out_ uint8_t *name, int length)');
const LockWindowsItself = user.func('bool __stdcall LockWorkStation()');
const DwmGetWindowAttribute = koffi.load('dwmapi.dll').func('int32_t __stdcall DwmGetWindowAttribute(intptr_t window, uint32_t attribute, _Out_ uint32_t *value, uint32_t size)');
const ThisModule = kernel.func('intptr_t __stdcall GetModuleHandleW(void *name)')(null) as number;
const CopyMemory = kernel.func('void __stdcall RtlMoveMemory(_Out_ uint8_t *to, intptr_t from, size_t bytes)');

let mode: GuardMode = 'password';
let windows = new Set<number>();
let touched = false;

const isDown = (key: number) => ((KeyState(key) as number) & 0x8000) !== 0;
const pointer = { x: 0, y: 0 };
const around: Surroundings = {
  get mode() {
    return mode;
  },
  alt: () => isDown(VK_ALT),
  control: () => isDown(VK_CONTROL),
  lockInFront: () => windows.has(FrontWindow() as number),
  lockUnderPointer: () => windows.has(GetAncestor(WindowFromPoint(pointer), ROOT) as number),
};
const rules = new LockRules();
const event = Buffer.alloc(EVENT_BYTES);

function guarding(passes: (message: number) => boolean) {
  return koffi.register((code: number, message: number, from: number) => {
    if (code === 0) {
      CopyMemory(event, from, EVENT_BYTES);
      if (!passes(Number(message))) return 1;
    }
    return NextHook(0, code, message, from) as number;
  }, koffi.pointer(Hook));
}

const onKey = guarding((message) => {
  const tag = event.readUInt32LE(KEY.extra);
  if (tag !== WEBSITE_INPUT) touched = true;
  return rules.key(message, event.readUInt32LE(KEY.code), tag, around);
});
const onMouse = guarding((message) => {
  const tag = event.readUInt32LE(MOUSE.extra);
  if (tag !== WEBSITE_INPUT && message !== WM_MOUSEMOVE) touched = true;
  pointer.x = event.readInt32LE(MOUSE.x);
  pointer.y = event.readInt32LE(MOUSE.y);
  return rules.mouse(message, tag, around);
});

let hooks: number[] = [];

function renew(): boolean {
  const next = [SetHook(WH_KEYBOARD_LL, onKey, ThisModule, 0) as number, SetHook(WH_MOUSE_LL, onMouse, ThisModule, 0) as number];
  if (!next.every(Boolean)) {
    next.filter(Boolean).forEach((hook) => RemoveHook(hook));
    return false;
  }
  hooks.forEach((hook) => RemoveHook(hook));
  hooks = next;
  return true;
}

/** Another program can take the keyboard, and a swipe on the touchpad shows another desktop of Windows. */
function isCovered(): boolean {
  if (!windows.size) return false;
  const hidden = [0];
  const [first] = windows;
  return (DwmGetWindowAttribute(first, CLOAKED, hidden, 4) === 0 && hidden[0] !== 0) || (mode === 'password' && !around.lockInFront());
}

const lastResort = new LastResort();

function watchFront(): void {
  const handle = FrontWindow() as number;
  const name = Buffer.alloc(128);
  const length = handle ? (ClassName(handle, name, name.length / 2) as number) : 0;
  const front = { handle, isLock: windows.has(handle), isTaskManager: name.toString('utf16le', 0, length * 2) === 'TaskManagerWindow' };
  if (windows.size && lastResort.isNeeded(front, mode, Date.now())) LockWindowsItself();
}

const tell = (what: FromGuard) => void process.send?.(what);

function every(ms: number, work: () => void): () => void {
  let next = Date.now() + ms;
  return () => {
    if (Date.now() < next) return;
    next = Date.now() + ms;
    work();
  };
}

const jobs = [
  every(TOUCHED_EVERY_MS, () => {
    if (touched) tell('touched');
    touched = false;
  }),
  every(LOOK_EVERY_MS, () => {
    watchFront();
    if (isCovered()) tell('covered');
  }),
  every(RENEW_EVERY_MS, renew),
];

process.on('message', (value: ToGuard) => {
  mode = value.mode;
  windows = new Set(value.windows);
});
// The app is gone while the PC is locked: it crashed, or somebody ended it. An unlocked PC ends this program first.
process.on('disconnect', () => {
  if (windows.size) LockWindowsItself();
  process.exit();
});

if (!renew()) {
  process.send?.('failed' satisfies FromGuard, () => process.exit(1));
} else {
  tell('ready');
  const message = Buffer.alloc(64);
  const turn = () => {
    WaitForInput(0, null, false, LONGEST_WAIT_MS, QS_ALLINPUT);
    // Windows calls the two hooks from inside this function.
    while (PeekMessage(message, 0, 0, 0, REMOVE));
    for (const job of jobs) job();
    setImmediate(turn);
  };
  turn();
}
