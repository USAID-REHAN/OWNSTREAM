import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseViewerMessage } from '../src/streaming';

const parse = (message: unknown) => parseViewerMessage(JSON.stringify(message));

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
