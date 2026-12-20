import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHostMessage, parseViewerMessage } from '../src/streaming';

const parse = (message: unknown) => parseViewerMessage(JSON.stringify(message));

describe('parseHostMessage', () => {
  it('reads what the PC shows, and ignores what it does not know', () => {
    const read = (message: unknown) => parseHostMessage(JSON.stringify(message));
    assert.deepEqual(read({ type: 'pong', t: 12.5 }), { type: 'pong', t: 12.5 });
    assert.deepEqual(read({ type: 'shown', what: 'game', freeGb: 1.5 }), { type: 'shown', what: 'game', freeGb: 1.5 });
    assert.deepEqual(read({ type: 'shown', what: 'starting', freeGb: 'little' }), { type: 'shown', what: 'starting' });
    // 'desktop' came from host apps before 20 Dec 2026; the website never shows the desktop of a PC.
    for (const other of [{ type: 'shown', what: 'cinema' }, { type: 'shown', what: 'desktop' }, { type: 'new' }, null, [], 'text']) assert.equal(read(other), null);
    assert.equal(parseHostMessage('{'), null);
  });
});

describe('parseViewerMessage', () => {
  it('accepts every kind of message and drops unknown fields', () => {
    const messages = [
      { type: 'key', code: 'KeyW', down: true },
      { type: 'mouse_move', dx: -12, dy: 4 },
      { type: 'mouse_button', button: 2, down: false },
      { type: 'wheel', dy: -120 },
      { type: 'release' },
      { type: 'ping', t: 12.5 },
      { type: 'quality', width: 1280, height: 720, frameRate: 60, bitrateKbps: 8000 },
    ];
    for (const message of messages) assert.deepEqual(parse({ ...message, extra: 'x' }), message);
  });

  it('refuses values outside their limits', () => {
    const wrong = [
      { type: 'key', code: 'Key W; calc.exe', down: true },
      { type: 'key', code: 'KeyW', down: 'yes' },
      { type: 'mouse_move', dx: 1e9, dy: 0 },
      { type: 'mouse_move', dx: 0.5, dy: 0 },
      { type: 'mouse_button', button: 9, down: true },
      { type: 'wheel', dy: 99_999 },
      { type: 'quality', width: 1280, height: 720, frameRate: 60, bitrateKbps: 999_999 },
      { type: 'quality', width: 1280 },
      { type: 'run', command: 'calc' },
      null,
      [],
      'text',
    ];
    for (const message of wrong) assert.equal(parse(message), null, JSON.stringify(message));
  });

  it('refuses text that is not a short JSON message', () => {
    assert.equal(parseViewerMessage('{'), null);
    assert.equal(parseViewerMessage(new ArrayBuffer(8)), null);
    assert.equal(parseViewerMessage(JSON.stringify({ type: 'release', pad: 'x'.repeat(500) })), null);
  });
});
