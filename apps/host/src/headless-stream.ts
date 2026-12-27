import { app } from 'electron';
import { join } from 'node:path';
import { nodeSystemActions } from './core/launcher';
import { print, runHeadless } from './headless-host';
import { createStreamEngine, useFastCapture } from './stream/stream-engine';
import { windowsDesktop } from './stream/windows-desktop';

// For the streaming test. Needs Electron and Windows: npx electron dist/headless-stream.js
// Every game of the library is replaced by a small window that moves (headless-game.ts). It is found, brought to the
// front and captured like a real game. Remote input is printed and not carried out.
// OWNSTREAM_REAL_GAME=1, for tests/system/real-game.mjs: starts the game itself, and carries out the remote input.
app.on('window-all-closed', () => undefined);
useFastCapture(app);
void app.whenReady().then(() => {
  const desktop = windowsDesktop();
  const real = process.env.OWNSTREAM_REAL_GAME === '1';
  runHeadless({
    desktop,
    startProgram: async (file, folder) => {
      print({ event: 'launch', how: 'program', target: file, folder });
      const game = await (real ? nodeSystemActions.startProgram(file, folder) : nodeSystemActions.startProgram(process.execPath, __dirname, [join(__dirname, 'headless-game.js')]));
      print({ event: 'game', pid: game.pid });
      return game;
    },
    streamEngine: createStreamEngine({
      files: join(__dirname, 'stream'),
      log: (text) => print({ event: 'stream_log', text }),
      desktop,
      ...(real ? {} : { sendInput: (inputs: Buffer, count: number) => print({ event: 'input', count, bytes: inputs.toString('hex') }) }),
    }),
  });
});
