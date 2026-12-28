/* global AudioContext, clearInterval, localStorage, navigator, setInterval */
// Plays a real game of this PC through the whole system: server, website, host app and the stream to Edge. It measures
// the frame rate, the delay and the sound. Not part of any automatic run, because it starts the game on the screen of
// this PC and presses keys in it.
//   node tests/system/real-game.mjs "D:\Games\Some Game\game.exe"
// SECONDS=60       how long to measure
// WAIT=30          seconds for the intro of the game before the measuring starts
// KEYS=Enter,KeyW  keys to press in the game before the measuring, one every KEY_GAP=4 seconds. Add :1500 to hold a key
//                  for so many milliseconds. Mouse is a click, and Pad13 is button 13 of a game controller.
// DURING=...       the same, again and again while it measures
// SHOTS=<folder>   saves pictures of the player
// MIN_FREE_GB=2.5  closes the game when Windows can hand out less memory than this, before other programs suffer
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const koffi = require('koffi');
const program = process.argv[2];
if (!program || !existsSync(program)) throw new Error('Give the full path of the game as the first argument');
const { SHOTS, BROWSER_CHANNEL = 'msedge', FIT = '1' } = process.env;
const number = (name, otherwise) => Number(process.env[name] ?? otherwise);
const list = (name) => (process.env[name] ?? '').split(',').filter(Boolean);
const title = basename(dirname(program));

const kernel = koffi.load('kernel32.dll');
const memoryStatus = kernel.func('bool __stdcall GlobalMemoryStatusEx(void *status)');
function freeGb() {
  const status = Buffer.alloc(64);
  status.writeUInt32LE(64, 0);
  memoryStatus(status);
  return Number(status.readBigUInt64LE(32)) / 2 ** 30;
}

let stack, ollama, host, browser, guard;
let lowest = Infinity;
const closeGame = () => {
  for (const { pid } of host?.events.filter((e) => e.event === 'game') ?? []) {
    try {
      process.kill(pid);
    } catch {
      // Already closed.
    }
  }
};

async function main() {
  stack = await startStack();
  ollama = await startFakeOllama();
  process.env.OWNSTREAM_REAL_GAME = '1';
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir(), streaming: true, games: dirname(program) });
  guard = setInterval(() => {
    lowest = Math.min(lowest, freeGb());
    if (freeGb() > number('MIN_FREE_GB', 2.5)) return;
    console.log(`GUARD: only ${freeGb().toFixed(1)} GB of memory left, closing the game`);
    closeGame();
  }, 200);
  browser = await chromium.launch({ channel: BROWSER_CHANNEL, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(60_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  // A controller that the script can press, in the place where the browser shows a real one.
  await context.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    window.pad = { connected: true, mapping: 'standard', id: 'Test controller', index: 0, axes: [0, 0, 0, 0], buttons };
    navigator.getGamepads = () => [window.pad];
  });
  const page = await context.newPage();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const shot = async (name) => SHOTS && page.screenshot({ path: join(SHOTS, `${name}.png`) });

  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Usaid');
  await page.getByLabel('Email').fill('real.game@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password');
  await page.getByLabel('Password again').fill('a-long-test-password');
  await button('Create account').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  const { code } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code);
  await page.goto(`${stack.webUrl}/devices`);
  await page.getByLabel('Code from the PC').fill(code);
  await button('Pair PC').click();
  await page.getByText('Home gaming PC is paired and online').waitFor();
  await page.evaluate(() => localStorage.setItem('ownstream.settings', JSON.stringify({ streamStats: true })));
  await page.goto(`${stack.webUrl}/games`);
  host.command({ cmd: 'set', preferences: { fitScreen: FIT === '1' } });
  host.command({ cmd: 'add_game', game: { title, launch: 'exe', launchTarget: program } });
  await page.getByRole('heading', { name: title, level: 1 }).waitFor();

  const clicked = Date.now();
  await button('Play').click();
  await page.getByRole('button', { name: /^(Switch and start|Start)$/ }).click();
  await page.waitForURL(/\/stream\//);
  await button('Click to play').waitFor({ timeout: 90_000 });
  console.log(`the player opened ${((Date.now() - clicked) / 1000).toFixed(1)} s after "Play"`);
  const picture = () =>
    page.evaluate(() => {
      const video = document.querySelector('video');
      return { width: video.videoWidth, height: video.videoHeight, frames: video.getVideoPlaybackQuality().totalVideoFrames, dropped: video.getVideoPlaybackQuality().droppedVideoFrames };
    });
  await waitFor('the first picture of the game', async () => (await picture()).frames > 5, 90_000);
  console.log(`the first picture came after ${((Date.now() - clicked) / 1000).toFixed(1)} s`, JSON.stringify(await picture()));

  // The loudest sound since the last question, from 0 to 1.
  await page.evaluate(() => {
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(document.querySelector('video').srcObject).connect(analyser);
    const wave = new Float32Array(analyser.fftSize);
    window.loudest = 0;
    setInterval(() => {
      analyser.getFloatTimeDomainData(wave);
      for (const value of wave) window.loudest = Math.max(window.loudest, Math.abs(value));
    }, 40);
  });
  const loudest = () => page.evaluate(() => [window.loudest, (window.loudest = 0)][0]);

  const press = async (entry) => {
    const [code, hold = '80'] = entry.split(':');
    if (code === 'Mouse') return page.mouse.click(680, 400);
    if (code.startsWith('Pad')) {
      const set = (pressed) => page.evaluate(([i, pressed]) => (window.pad.buttons[i] = { pressed, touched: pressed, value: Number(pressed) }), [Number(code.slice(3)), pressed]);
      await set(true);
      await page.waitForTimeout(Number(hold));
      return set(false);
    }
    await page.keyboard.down(code);
    await page.waitForTimeout(Number(hold));
    await page.keyboard.up(code);
  };
  await page.waitForTimeout(number('WAIT', 30) * 1000);
  await shot('1-before-keys');
  await button('Click to play').click();
  await page.getByText('to get your mouse back').waitFor();
  for (const [i, key] of list('KEYS').entries()) {
    await press(key);
    await page.waitForTimeout(number('KEY_GAP', 4) * 1000);
    await shot(`2-key-${String(i + 1).padStart(2, '0')}-${key.replace(':', '-')}`);
  }

  const seconds = number('SECONDS', 60);
  const during = list('DURING');
  const samples = [];
  let last = { ...(await picture()), at: Date.now() };
  await loudest();
  const end = Date.now() + seconds * 1000;
  for (let i = 0; Date.now() < end; i++) {
    const until = Date.now() + 5_000;
    if (during.length) await press(during[i % during.length]);
    await page.waitForTimeout(Math.max(0, until - Date.now()));
    const now = { ...(await picture()), at: Date.now() };
    const fps = (now.frames - last.frames) / ((now.at - last.at) / 1000);
    const readings = (await page.locator('dl').first().innerText()).replace(/\s*\n\s*/g, ' ');
    const sound = await loudest();
    samples.push({ fps, sound, readings, size: `${now.width}x${now.height}` });
    console.log(`${String((i + 1) * 5).padStart(3)} s: ${fps.toFixed(1)} FPS, ${now.width} x ${now.height}, sound ${sound.toFixed(3)}, ${readings}, free memory ${freeGb().toFixed(1)} GB`);
    if (i % 6 === 0) await shot(`3-play-${String((i + 1) * 5).padStart(3, '0')}s`);
    last = now;
  }
  const sorted = samples.map((s) => s.fps).sort((a, b) => a - b);
  const delays = samples.map((s) => Number(/([\d.]+)\s*ms/.exec(s.readings)?.[1])).filter(Number.isFinite);
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  console.log('\nRESULT', title);
  console.log(`frame rate: average ${average(sorted).toFixed(1)}, lowest ${sorted[0].toFixed(1)}, highest ${sorted.at(-1).toFixed(1)} FPS`);
  if (delays.length) console.log(`delay: average ${average(delays).toFixed(0)}, highest ${Math.max(...delays)} ms`);
  console.log(`sound: heard in ${samples.filter((s) => s.sound > 0.001).length} of ${samples.length} samples`);
  console.log(`dropped in the browser: ${last.dropped} of ${last.frames} pictures`);

  await page.evaluate(() => document.exitPointerLock());
  await page.mouse.move(640, 340);
  await page.getByRole('button', { name: 'End session' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
  await waitFor('the end of the session', async () => (await stack.db.query("SELECT 1 FROM stream_sessions WHERE status = 'ended'")).rows.length === 1).catch(() => shot('4-end'));
  console.log('saved in the database:', (await stack.db.query('SELECT status, avg_fps, avg_latency_ms FROM stream_sessions')).rows);
}

try {
  await main();
} catch (error) {
  console.log('FAILED', error.message);
  console.log(host?.events.filter((e) => !['input', 'state'].includes(e.event)).slice(-25).map((e) => JSON.stringify(e)).join('\n'));
  process.exitCode = 1;
} finally {
  clearInterval(guard);
  closeGame();
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
  console.log(`least free memory: ${lowest.toFixed(1)} GB`);
}
