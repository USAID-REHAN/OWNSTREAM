import { connect } from 'node:net';

/** The port of Sunshine's own settings page, which is open whenever Sunshine runs. */
const SUNSHINE_PORT = 47_990;

/** Pro mode leaves capture, sound and input to Sunshine, so it only has to be running. */
export function isSunshineRunning(port = SUNSHINE_PORT): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1', timeout: 2_000 });
    const answer = (running: boolean) => {
      socket.destroy();
      resolve(running);
    };
    socket.once('connect', () => answer(true));
    socket.once('timeout', () => answer(false));
    socket.once('error', () => answer(false));
  });
}
