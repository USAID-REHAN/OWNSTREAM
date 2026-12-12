import { createServer } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import { scanCodeOf } from '../src/stream/keyboard';
import { INPUT_SIZE, RemoteInput } from '../src/stream/remote-input';
import { isSunshineRunning } from '../src/stream/sunshine';
import { FIRST_CONTACT_MS, ViewerWatch } from '../src/stream/viewer-watch';

const hex = (input: Buffer) => input.toString('hex');
const key = (scan: number, flags: number) => {
  const input = Buffer.alloc(INPUT_SIZE);
  input.writeUInt32LE(1, 0);
  input.writeUInt16LE(scan, 10);
  input.writeUInt32LE(flags, 12);
  return hex(input);
};
const mouse = (dx: number, dy: number, data: number, flags: number) => {
  const input = Buffer.alloc(INPUT_SIZE);
  [dx, dy, data, flags].forEach((value, i) => input.writeInt32LE(value, 8 + i * 4));
  return hex(input);
};

describe('scanCodeOf', () => {
  it('knows the keys that games use', () => {
    expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((code) => scanCodeOf(code)?.scan)).toEqual([0x11, 0x1e, 0x1f, 0x20]);
    expect(scanCodeOf('KeyM')).toEqual({ scan: 0x32, extended: false });
    expect(scanCodeOf('Digit0')).toEqual({ scan: 0x0b, extended: false });
    expect(scanCodeOf('F10')).toEqual({ scan: 0x44, extended: false });
    expect(scanCodeOf('ArrowUp')).toEqual({ scan: 0x48, extended: true });
    expect(scanCodeOf('Numpad8')).toEqual({ scan: 0x48, extended: false });
  });

  it('ignores names that are not keys', () => {
    expect(scanCodeOf('MediaPlayPause')).toBeNull();
    expect(scanCodeOf('constructor')).toBeNull();
  });
});

describe('RemoteInput', () => {
  let sent: string[];
  let input: RemoteInput;
  beforeEach(() => {
    sent = [];
    input = new RemoteInput((buffer, count) => {
      expect(buffer.length).toBe(count * INPUT_SIZE);
      for (let i = 0; i < count; i++) sent.push(hex(buffer.subarray(i * INPUT_SIZE, (i + 1) * INPUT_SIZE)));
    });
  });

  it('writes key, mouse and wheel input as Windows expects it', () => {
    input.handle({ type: 'key', code: 'KeyW', down: true });
    input.handle({ type: 'key', code: 'ArrowUp', down: false });
    input.handle({ type: 'mouse_move', dx: -5, dy: 12 });
    input.handle({ type: 'mouse_button', button: 2, down: true });
    input.handle({ type: 'mouse_button', button: 4, down: false });
    input.handle({ type: 'wheel', dy: 120 });
    expect(sent).toEqual([key(0x11, 0x8), key(0x48, 0x8 | 0x1 | 0x2), mouse(-5, 12, 0, 0x1), mouse(0, 0, 0, 0x8), mouse(0, 0, 2, 0x100), mouse(0, 0, -120, 0x800)]);
  });

  it('lets go of everything that is still held down, once', () => {
    input.handle({ type: 'key', code: 'KeyW', down: true });
    input.handle({ type: 'key', code: 'KeyW', down: true });
    input.handle({ type: 'key', code: 'ShiftLeft', down: true });
    input.handle({ type: 'key', code: 'ShiftLeft', down: false });
    input.handle({ type: 'mouse_button', button: 0, down: true });
    sent = [];
    input.handle({ type: 'release' });
    expect(sent).toEqual([key(0x11, 0x8 | 0x2), mouse(0, 0, 0, 0x4)]);
    sent = [];
    input.releaseAll();
    expect(sent).toEqual([]);
  });

  it('ignores keys it does not know', () => {
    input.handle({ type: 'key', code: 'LaunchMail', down: true });
    expect(sent).toEqual([]);
  });
});

describe('ViewerWatch (T20)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives the browser time to connect, then ends the session after 15 silent seconds', () => {
    const lost = vi.fn();
    const watch = new ViewerWatch(lost);
    vi.advanceTimersByTime(FIRST_CONTACT_MS - 1);
    watch.heard();
    for (let second = 0; second < 120; second++) {
      vi.advanceTimersByTime(1_000);
      watch.heard();
    }
    vi.advanceTimersByTime(14_999);
    expect(lost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(lost).toHaveBeenCalledExactlyOnceWith('the browser was gone for 15 seconds');
    watch.heard();
    vi.advanceTimersByTime(60_000);
    expect(lost).toHaveBeenCalledOnce();
  });

  it('ends a session that no browser ever opened, and stays quiet after stop()', () => {
    const lost = vi.fn();
    new ViewerWatch(lost);
    new ViewerWatch(lost).stop();
    vi.advanceTimersByTime(FIRST_CONTACT_MS);
    expect(lost).toHaveBeenCalledExactlyOnceWith('no browser connected to the stream');
  });
});

describe('isSunshineRunning', () => {
  it('looks for the port of Sunshine', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    expect(await isSunshineRunning(port)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await isSunshineRunning(port)).toBe(false);
  });
});
