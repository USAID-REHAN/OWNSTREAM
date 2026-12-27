import { InputMessage, parseViewerMessage } from '@ownstream/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { BUTTONS, GamepadInput } from './gamepad';

let sent: InputMessage[];
let input: GamepadInput;
const pad = (pressed: number[] = [], axes = [0, 0, 0, 0]) => ({
  axes,
  buttons: BUTTONS.map((_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
});
const take = () => sent.splice(0);

beforeEach(() => {
  sent = [];
  input = new GamepadInput((message) => sent.push(message));
});

describe('GamepadInput', () => {
  it('presses a key once and lets go of it once', () => {
    input.update(pad([0]), 0);
    input.update(pad([0]), 16);
    input.update(pad(), 32);
    expect(take()).toEqual([
      { type: 'key', code: 'Space', down: true },
      { type: 'key', code: 'Space', down: false },
    ]);
  });

  it('shoots and aims with the triggers, also when they are only half pulled', () => {
    const half = pad();
    half.buttons[7] = { pressed: false, touched: true, value: 0.6 };
    input.update(half, 0);
    expect(take()).toEqual([{ type: 'mouse_button', button: 0, down: true }]);
  });

  it('walks with the left stick, and does not flicker at the edge', () => {
    input.update(pad([], [0.05, -1, 0, 0]), 0);
    expect(take()).toEqual([{ type: 'key', code: 'KeyW', down: true }]);
    input.update(pad([], [0, -0.35, 0, 0]), 16);
    expect(take()).toEqual([]);
    input.update(pad([], [0, -0.2, 0, 0]), 32);
    expect(take()).toEqual([{ type: 'key', code: 'KeyW', down: false }]);
  });

  it('looks around with the right stick, and a resting stick moves nothing', () => {
    input.update(pad([], [0, 0, 0.1, -0.1]), 0);
    input.update(pad([], [0, 0, 1, 0]), 20);
    const [move] = take() as { type: string; dx: number; dy: number }[];
    expect(move).toMatchObject({ type: 'mouse_move', dy: 0 });
    expect(move.dx).toBe(30);
    // The tab was hidden for ten seconds.
    input.update(pad([], [0, 0, 1, 0]), 10_000);
    expect((take()[0] as { dx: number }).dx).toBe(75);
  });

  it('keeps the slow moves: the parts of a pixel are added up', () => {
    let total = 0;
    for (let i = 0; i <= 60; i++) input.update(pad([], [0, 0, 0.25, 0]), i * 16);
    for (const move of take() as { dx: number }[]) total += move.dx;
    expect(total).toBeGreaterThan(15);
  });

  it('lets go of everything when the controller is gone', () => {
    input.update(pad([0, 7], [0, 1, 0, 0]), 0);
    take();
    input.letGo();
    expect(take()).toEqual([
      { type: 'key', code: 'Space', down: false },
      { type: 'mouse_button', button: 0, down: false },
      { type: 'key', code: 'KeyS', down: false },
    ]);
  });

  it('sends only what the PC accepts', () => {
    input.update(pad(BUTTONS.map((_, i) => i), [1, 1, 1, 1]), 0);
    input.update(pad([], [-1, -1, -1, -1]), 16);
    const messages = take();
    // Every key also has to be in the list of apps/host/test/stream.test.ts, where Windows has to know it.
    expect(messages.length).toBeGreaterThan(30);
    for (const message of messages) expect(parseViewerMessage(JSON.stringify(message))).toEqual(message);
  });
});
