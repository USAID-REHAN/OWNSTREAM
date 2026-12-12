/**
 * Keys by their place on the keyboard: KeyboardEvent.code in the browser, and the hardware scan code in
 * Windows. Games read scan codes, so WASD works with every keyboard layout.
 */
const SCAN_CODES: Record<string, number> = {
  Escape: 0x01, Minus: 0x0c, Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f, BracketLeft: 0x1a, BracketRight: 0x1b, Enter: 0x1c,
  ControlLeft: 0x1d, Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2a, Backslash: 0x2b, IntlBackslash: 0x56,
  Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39, CapsLock: 0x3a,
  NumLock: 0x45, ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a, Numpad4: 0x4b, Numpad5: 0x4c,
  Numpad6: 0x4d, NumpadAdd: 0x4e, Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51, Numpad0: 0x52, NumpadDecimal: 0x53, F11: 0x57, F12: 0x58,
};

/** These keys send the prefix E0 before their scan code. */
const EXTENDED: Record<string, number> = {
  NumpadEnter: 0x1c, ControlRight: 0x1d, NumpadDivide: 0x35, PrintScreen: 0x37, AltRight: 0x38, Home: 0x47, ArrowUp: 0x48, PageUp: 0x49,
  ArrowLeft: 0x4b, ArrowRight: 0x4d, End: 0x4f, ArrowDown: 0x50, PageDown: 0x51, Insert: 0x52, Delete: 0x53, MetaLeft: 0x5b,
  MetaRight: 0x5c, ContextMenu: 0x5d,
};

[...'1234567890'].forEach((digit, i) => (SCAN_CODES[`Digit${digit}`] = 0x02 + i));
[...'QWERTYUIOP'].forEach((letter, i) => (SCAN_CODES[`Key${letter}`] = 0x10 + i));
[...'ASDFGHJKL'].forEach((letter, i) => (SCAN_CODES[`Key${letter}`] = 0x1e + i));
[...'ZXCVBNM'].forEach((letter, i) => (SCAN_CODES[`Key${letter}`] = 0x2c + i));
for (let i = 1; i <= 10; i++) SCAN_CODES[`F${i}`] = 0x3a + i;

export interface ScanCode {
  scan: number;
  extended: boolean;
}

/** Null for a key that Windows has no scan code for, such as a media key. */
export function scanCodeOf(code: string): ScanCode | null {
  if (Object.hasOwn(SCAN_CODES, code)) return { scan: SCAN_CODES[code], extended: false };
  if (Object.hasOwn(EXTENDED, code)) return { scan: EXTENDED[code], extended: true };
  return null;
}
