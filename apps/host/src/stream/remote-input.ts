import type { InputMessage } from '@ownstream/shared';
import { ScanCode, scanCodeOf } from './keyboard';

/** Size of the Windows INPUT structure in a 64 bit program. */
export const INPUT_SIZE = 40;
const TYPE_MOUSE = 0;
const TYPE_KEYBOARD = 1;

const KEY_EXTENDED = 0x0001;
const KEY_UP = 0x0002;
const KEY_SCANCODE = 0x0008;

const MOUSE_MOVE = 0x0001;
const MOUSE_WHEEL = 0x0800;
const XBUTTON1 = 1;
const XBUTTON2 = 2;
/** MouseEvent.button in the browser: the Windows flags for down and up, and the extra data. */
const BUTTONS = [
  { down: 0x0002, up: 0x0004, data: 0 },
  { down: 0x0020, up: 0x0040, data: 0 },
  { down: 0x0008, up: 0x0010, data: 0 },
  { down: 0x0080, up: 0x0100, data: XBUTTON1 },
  { down: 0x0080, up: 0x0100, data: XBUTTON2 },
];

/** Hands one or more INPUT structures to Windows. */
export type SendInput = (inputs: Buffer, count: number) => void;

/**
 * Turns the messages of the browser into keyboard and mouse input, and remembers what is held down, so
 * that nothing stays pressed when the browser disappears.
 */
export class RemoteInput {
  private readonly keys = new Map<string, ScanCode>();
  private readonly buttons = new Set<number>();

  constructor(private readonly send: SendInput) {}

  handle(message: InputMessage): void {
    switch (message.type) {
      case 'key': {
        const key = scanCodeOf(message.code);
        if (!key) return;
        if (message.down) this.keys.set(message.code, key);
        else this.keys.delete(message.code);
        return this.send(keyInput(key, message.down), 1);
      }
      case 'mouse_button':
        if (message.down) this.buttons.add(message.button);
        else this.buttons.delete(message.button);
        return this.send(buttonInput(message.button, message.down), 1);
      case 'mouse_move':
        return this.send(mouseInput(message.dx, message.dy, 0, MOUSE_MOVE), 1);
      case 'wheel':
        // The browser counts down as positive, Windows counts up as positive.
        return message.dy ? this.send(mouseInput(0, 0, -message.dy, MOUSE_WHEEL), 1) : undefined;
      case 'release':
        return this.releaseAll();
    }
  }

  releaseAll(): void {
    const inputs = [...[...this.keys.values()].map((key) => keyInput(key, false)), ...[...this.buttons].map((button) => buttonInput(button, false))];
    this.keys.clear();
    this.buttons.clear();
    if (inputs.length) this.send(Buffer.concat(inputs), inputs.length);
  }
}

function keyInput({ scan, extended }: ScanCode, down: boolean): Buffer {
  const input = Buffer.alloc(INPUT_SIZE);
  input.writeUInt32LE(TYPE_KEYBOARD, 0);
  input.writeUInt16LE(scan, 10);
  input.writeUInt32LE(KEY_SCANCODE | (extended ? KEY_EXTENDED : 0) | (down ? 0 : KEY_UP), 12);
  return input;
}

function buttonInput(button: number, down: boolean): Buffer {
  const { data, ...flags } = BUTTONS[button];
  return mouseInput(0, 0, data, down ? flags.down : flags.up);
}

function mouseInput(dx: number, dy: number, data: number, flags: number): Buffer {
  const input = Buffer.alloc(INPUT_SIZE);
  input.writeUInt32LE(TYPE_MOUSE, 0);
  input.writeInt32LE(dx, 8);
  input.writeInt32LE(dy, 12);
  input.writeInt32LE(data, 16);
  input.writeUInt32LE(flags, 20);
  return input;
}
