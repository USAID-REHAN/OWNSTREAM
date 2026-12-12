import { INPUT_SIZE, SendInput } from './remote-input';

/** The real SendInput function of Windows. koffi calls it without a compiled addon of our own. */
export function windowsSendInput(): SendInput {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when a stream starts, and only on Windows
  const koffi = require('koffi') as typeof import('koffi');
  const call = koffi.load('user32.dll').func('uint32_t __stdcall SendInput(uint32_t count, const void *inputs, int size)');
  // Windows refuses input for a program that runs as administrator. There is nothing useful to do about it here.
  return (inputs, count) => void call(count, inputs, INPUT_SIZE);
}
