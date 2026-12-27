import { WEBSITE_INPUT } from '../lock/lock-rules';
import { INPUT_SIZE, SendInput } from './remote-input';

/** The real SendInput function of Windows. koffi calls it without a compiled addon of our own. */
export function windowsSendInput(): SendInput {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when a stream starts, and only on Windows
  const koffi = require('koffi') as typeof import('koffi');
  const call = koffi.load('user32.dll').func('uint32_t __stdcall SendInput(uint32_t count, const void *inputs, int size)');
  // Windows refuses input for a program that runs as administrator. There is nothing useful to do about it here.
  return (inputs, count) => void call(count, tagged(inputs), INPUT_SIZE);
}

const TYPE_KEYBOARD = 1;
/** Where dwExtraInfo is in an INPUT structure of a 64 bit program. */
const KEYBOARD_EXTRA = 24;
const MOUSE_EXTRA = 32;

/** Marks input as coming from the website. The lock of this PC lets nothing else pass (see lock-rules.ts). */
export function tagged(inputs: Buffer): Buffer {
  for (let at = 0; at < inputs.length; at += INPUT_SIZE) {
    inputs.writeUInt32LE(WEBSITE_INPUT, at + (inputs.readUInt32LE(at) === TYPE_KEYBOARD ? KEYBOARD_EXTRA : MOUSE_EXTRA));
  }
  return inputs;
}
