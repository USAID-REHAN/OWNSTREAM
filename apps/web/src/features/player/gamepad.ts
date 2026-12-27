import type { InputMessage } from '@ownstream/shared';

type Target = { key: string } | { button: number };

/**
 * What each button of a controller presses on the PC, by its place in the standard layout of browsers (an Xbox
 * controller; others are the same by position). A real controller on the PC would need a driver that is no longer
 * maintained, so the controller plays with the keys and the mouse, which every PC game has.
 */
export const BUTTONS: readonly { name: string; does: string; target: Target }[] = [
  { name: 'A', does: 'Space', target: { key: 'Space' } },
  { name: 'B', does: 'Ctrl', target: { key: 'ControlLeft' } },
  { name: 'X', does: 'R', target: { key: 'KeyR' } },
  { name: 'Y', does: 'E', target: { key: 'KeyE' } },
  { name: 'LB', does: 'Q', target: { key: 'KeyQ' } },
  { name: 'RB', does: 'F', target: { key: 'KeyF' } },
  { name: 'LT', does: 'Right mouse button', target: { button: 2 } },
  { name: 'RT', does: 'Left mouse button', target: { button: 0 } },
  { name: 'View', does: 'Tab', target: { key: 'Tab' } },
  { name: 'Menu', does: 'Esc', target: { key: 'Escape' } },
  { name: 'Left stick press', does: 'Shift', target: { key: 'ShiftLeft' } },
  { name: 'Right stick press', does: 'C', target: { key: 'KeyC' } },
  { name: 'D-pad up', does: 'Arrow up', target: { key: 'ArrowUp' } },
  { name: 'D-pad down', does: 'Arrow down', target: { key: 'ArrowDown' } },
  { name: 'D-pad left', does: 'Arrow left', target: { key: 'ArrowLeft' } },
  { name: 'D-pad right', does: 'Arrow right', target: { key: 'ArrowRight' } },
];

/** The left stick walks. Axis 0 is left and right, axis 1 is up and down. */
const WALK: readonly { axis: number; sign: 1 | -1; key: string }[] = [
  { axis: 1, sign: -1, key: 'KeyW' },
  { axis: 1, sign: 1, key: 'KeyS' },
  { axis: 0, sign: -1, key: 'KeyA' },
  { axis: 0, sign: 1, key: 'KeyD' },
];

/** A stick that rests is never exactly in the middle. It lets go a little later than it presses, so a key does not flicker. */
const PRESS_AT = 0.4;
const LET_GO_AT = 0.3;
const TRIGGER_AT = 0.4;
const LOOK_FROM = 0.15;
/** How far the mouse moves in a second with the right stick pushed all the way. */
const LOOK_SPEED = 1_500;
/** After a pause, for example a hidden tab, the mouse must not jump. */
const LONGEST_STEP_MS = 50;

/** Turns the state of a controller into keys and mouse moves, and sends only what changed. */
export class GamepadInput {
  private readonly held = new Map<string, Target>();
  /** Parts of a pixel that are left over, so slow moves are not lost. */
  private restX = 0;
  private restY = 0;
  private last: number | null = null;

  constructor(private readonly send: (message: InputMessage) => void) {}

  update(pad: Pick<Gamepad, 'buttons' | 'axes'>, now: number): void {
    BUTTONS.forEach(({ target }, i) => {
      const button = pad.buttons[i];
      this.set(`button ${i}`, target, !!button && (button.pressed || button.value > TRIGGER_AT));
    });
    for (const { axis, sign, key } of WALK) {
      const name = `walk ${key}`;
      this.set(name, { key }, (pad.axes[axis] ?? 0) * sign > (this.held.has(name) ? LET_GO_AT : PRESS_AT));
    }
    this.look(pad.axes[2] ?? 0, pad.axes[3] ?? 0, now);
  }

  /** Lets go of everything the controller holds, for example when it is unplugged or the player gets the mouse back. */
  letGo(): void {
    for (const [name, target] of [...this.held]) this.set(name, target, false);
    this.restX = this.restY = 0;
    this.last = null;
  }

  private set(name: string, target: Target, down: boolean): void {
    if (this.held.has(name) === down) return;
    if (down) this.held.set(name, target);
    else this.held.delete(name);
    this.send('key' in target ? { type: 'key', code: target.key, down } : { type: 'mouse_button', button: target.button, down });
  }

  private look(x: number, y: number, now: number): void {
    const seconds = Math.min(now - (this.last ?? now), LONGEST_STEP_MS) / 1_000;
    this.last = now;
    const push = Math.min(1, Math.hypot(x, y));
    if (push < LOOK_FROM) {
      this.restX = this.restY = 0;
      return;
    }
    // Slow near the middle, to aim, and fast at the edge, to turn around.
    const distance = ((push - LOOK_FROM) / (1 - LOOK_FROM)) ** 2 * LOOK_SPEED * seconds;
    this.restX += (x / push) * distance;
    this.restY += (y / push) * distance;
    const dx = Math.trunc(this.restX);
    const dy = Math.trunc(this.restY);
    if (!dx && !dy) return;
    this.restX -= dx;
    this.restY -= dy;
    this.send({ type: 'mouse_move', dx, dy });
  }
}

/** The first controller with the standard layout. A browser shows one only after a button on it was pressed. */
export function findGamepad(): Gamepad | null {
  return navigator.getGamepads?.().find((pad) => pad?.connected && pad.mapping === 'standard') ?? null;
}

/** Reads the controller once for every picture on the screen until the returned function is called. */
export function followGamepad(send: (message: InputMessage) => void): () => void {
  const input = new GamepadInput(send);
  let had = false;
  const step = (now: number) => {
    const pad = findGamepad();
    if (pad) input.update(pad, now);
    else if (had) input.letGo();
    had = pad !== null;
    frame = requestAnimationFrame(step);
  };
  let frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    input.letGo();
  };
}
