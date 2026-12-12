import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { print, runHeadless } from './headless-host';
import { createStreamEngine } from './stream/stream-engine';

// For the streaming test. Needs Electron: npx electron dist/headless-stream.js
// Remote input is printed and not carried out, so the mouse of the person at this PC stays where it is.
app.on('window-all-closed', () => undefined);
void app.whenReady().then(() => {
  showMovement();
  runHeadless(
    createStreamEngine({
      files: join(__dirname, 'stream'),
      log: (text) => print({ event: 'stream_log', text }),
      sendInput: (inputs, count) => print({ event: 'input', count, bytes: inputs.toString('hex') }),
    }),
  );
});

/** Windows gives a new picture only when something on the screen changes. */
function showMovement(): void {
  const window = new BrowserWindow({ width: 360, height: 240, x: 40, y: 40, show: false, frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true });
  const page = `<style>body{margin:0;background:#10141f;overflow:hidden}i{position:absolute;width:90px;height:90px;border-radius:50%;background:#2dd4bf;animation:m 1.3s linear infinite alternate}@keyframes m{from{transform:translate(0,0)}to{transform:translate(270px,150px)}}</style><i></i>`;
  void window.loadURL(`data:text/html,${encodeURIComponent(page)}`);
  window.once('ready-to-show', () => window.showInactive());
}
