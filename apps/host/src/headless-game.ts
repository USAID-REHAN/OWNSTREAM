import { app, BrowserWindow, screen } from 'electron';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for a game in the streaming test: a normal window with a frame, in which everything moves all the time.
// It ends by itself when the test is gone.
const PAGE = `<title>Stand-in game</title><style>body{margin:0;background:#10141f}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas><script>
const c=document.querySelector('canvas'),g=c.getContext('2d');c.width=960;c.height=540;let n=0;
(function draw(){n++;for(let i=0;i<24;i++){g.fillStyle='hsl('+(i*15+n*2)+' 70% 45%)';g.fillRect(i*40,0,40,540)}g.fillStyle='#fff';g.fillRect((n*8)%960,240,60,60);requestAnimationFrame(draw)})()</script>`;

app.setPath('userData', mkdtempSync(join(tmpdir(), 'ownstream-game-')));
void app.whenReady().then(() => {
  const { scaleFactor } = screen.getPrimaryDisplay();
  const window = new BrowserWindow({ width: Math.round(1600 / scaleFactor), height: Math.round(900 / scaleFactor), show: false, webPreferences: { backgroundThrottling: false } });
  window.setMenu(null);
  void window.loadURL(`data:text/html,${encodeURIComponent(PAGE)}`);
  window.once('ready-to-show', () => window.show());
  setTimeout(() => app.exit(), 10 * 60_000);
});
