/* global OffscreenCanvas, localStorage, innerWidth, innerHeight */
// The built in stream for real: the host app starts a stand-in game, finds its window, captures only that, and Edge
// shows it. It needs Windows with a screen and a graphics card, so it is not part of the CI run. Start it with
// npm run test:stream, and leave the mouse and the keyboard alone while it runs: the window of the game comes to
// the front, as in a real session. Input from the browser is printed and not carried out.
// STREAM_SECONDS sets how long the first stream runs. FULL_SCREEN=1 also changes the screen to Full HD and fills it,
// which makes the screen go black for a moment. SHOTS=<folder> saves pictures of the player, and
// EVENTS=<file> everything the host app reported. RELAY_ONLY=1 lets the browser use only a TURN relay
// (fake-turn.mjs), as on a network that blocks direct connections.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { startFakeTurn } from './fake-turn.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const SECONDS = Number(process.env.STREAM_SECONDS ?? 15);
const RELAY_ONLY = process.env.RELAY_ONLY === '1';

let stack, turn, ollama, host, games, browser, context, page;
const button = (name) => page.getByRole('button', { name, exact: true });
const rows = async (sql, ...values) => (await stack.db.query(sql, values)).rows;
const picture = () =>
  page.evaluate(() => {
    const video = document.querySelector('video');
    return { width: video.videoWidth, height: video.videoHeight, frames: video.getVideoPlaybackQuality().totalVideoFrames, tracks: video.srcObject?.getTracks().map((t) => t.kind) ?? [] };
  });
/** The first byte of a Windows INPUT structure is 1 for the keyboard and 0 for the mouse. */
const isKey = (e) => e.event === 'input' && e.bytes.startsWith('01');
const readings = () => page.locator('dl').first().innerText();
const shot = async (name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
/** The share of the picture that has the strong colours of the stand-in game. The desktop has few of them. */
const colours = () =>
  page.evaluate(() => {
    const canvas = new OffscreenCanvas(160, 90);
    const context = canvas.getContext('2d');
    context.drawImage(document.querySelector('video'), 0, 0, 160, 90);
    const { data } = context.getImageData(0, 0, 160, 90);
    let strong = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 70) strong += 1;
    return strong / (160 * 90);
  });

function minimiseGame() {
  const user = createRequire(import.meta.url)('koffi').load('user32.dll');
  const find = user.func('intptr_t __stdcall FindWindowW(const char16_t *kind, const char16_t *title)');
  user.func('bool __stdcall ShowWindowAsync(intptr_t handle, int how)')(find(null, 'Stand-in game'), 6);
}

async function playing() {
  await button('Click to play')
    .waitFor()
    .catch(async (error) => {
      throw new Error(`${error.message}\nThe page shows: ${await page.locator('main').innerText()}`);
    });
  const before = (await picture()).frames;
  await waitFor('a moving picture', async () => (await picture()).frames > before + 5);
}

async function startSession() {
  await page.goto(`${stack.webUrl}/games`);
  await button('Play').click();
  await page.getByRole('button', { name: /^(Switch and start|Start)$/ }).click();
  await page.waitForURL(/\/stream\//);
}

before(async () => {
  if (RELAY_ONLY) {
    turn = await startFakeTurn();
    Object.assign(process.env, { TURN_URL: turn.url, TURN_USERNAME: turn.username, TURN_CREDENTIAL: turn.credential });
  }
  stack = await startStack();
  ollama = await startFakeOllama();
  // Not in the folder for temporary files: the host app never takes that for a folder of games.
  games = mkdtempSync(join(import.meta.dirname, '.work-games-'));
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir(), streaming: true, games });
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: !process.env.SHOW_BROWSER });
  context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(30_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  if (RELAY_ONLY) {
    await context.addInitScript(() => {
      window.RTCPeerConnection = class extends window.RTCPeerConnection {
        constructor(settings) {
          super({ ...settings, iceTransportPolicy: 'relay' });
        }
      };
    });
  }
  page = await context.newPage();

  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Usaid');
  await page.getByLabel('Email').fill('stream.test@example.com');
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
  host.command({ cmd: 'set', preferences: { fitScreen: process.env.FULL_SCREEN === '1' } });
  const program = join(games, 'mafia.exe');
  writeFileSync(program, '');
  host.command({ cmd: 'add_game', game: { title: 'Mafia II', launch: 'exe', launchTarget: program } });
  await page.getByRole('heading', { name: 'Mafia II', level: 1 }).waitFor();
});

after(async () => {
  // What the PC did, to find out why a run failed.
  if (process.env.EVENTS) writeFileSync(process.env.EVENTS, (host?.events ?? []).map((e) => JSON.stringify(e)).join('\n'));
  await browser?.close();
  if (games) rmSync(games, { recursive: true, force: true });
  await host?.stop();
  // The app closes a game when its session ends, but not when somebody quits the app, as here.
  for (const { pid } of host?.events.filter((e) => e.event === 'game') ?? []) {
    try {
      process.kill(pid);
    } catch {
      // Already closed.
    }
  }
  await ollama?.stop();
  await stack?.stop();
  turn?.stop();
});

describe('The built in stream', { concurrency: false }, () => {
  it('shows only the game, with its sound', async () => {
    await startSession();
    await playing();
    const first = await picture();
    assert.deepEqual(first.tracks.sort(), ['audio', 'video']);
    await shot('player');
    const share = await colours();
    console.log(`${Math.round(share * 100)} % of the picture is the game`);
    assert.ok(share > 0.8, 'the picture should show only the window of the game');
    for (let second = 0; second < SECONDS; second += 5) {
      await page.waitForTimeout(5_000);
      console.log(`${second + 5} s:`, (await readings()).replace(/\n/g, ' '), JSON.stringify(await picture()));
    }
    assert.match(await readings(), RELAY_ONLY ? /through a relay server/ : /straight from your PC/);
    if (turn) console.log(`the relay passed on ${(turn.seen.relayedBytes / 2 ** 20).toFixed(1)} MB and first refused ${turn.seen.refused} requests without a password`);
    const started = { ...(await picture()), at: Date.now() };
    await page.waitForTimeout(5_000);
    const fps = ((await picture()).frames - started.frames) / ((Date.now() - started.at) / 1000);
    console.log(`measured ${fps.toFixed(1)} pictures a second`);
    // Without the change to Full HD, a 4K screen and other programs keep it at about 27 to 41.
    assert.ok(fps > (process.env.FULL_SCREEN === '1' ? 40 : 20), 'the picture should move smoothly');
  });

  it('sends the keyboard and the mouse, and lets go of a held key when the mouse is free again', async () => {
    const from = host.events.length;
    await button('Click to play').click();
    await page.getByText('to get your mouse back').waitFor();
    await page.mouse.move(500, 300);
    await page.mouse.move(540, 320);
    await host.waitForEvent('a mouse move', (e) => e.event === 'input', from);
    const beforeKey = host.events.length;
    await page.keyboard.down('KeyW');
    const down = await host.waitForEvent('W down', isKey, beforeKey);
    const beforeRelease = host.events.length;
    await page.evaluate(() => document.exitPointerLock());
    const up = await host.waitForEvent('W up', isKey, beforeRelease);
    // Bytes 10 and 11 hold the scan code of W (0x11), byte 12 the flags: 8 is "scan code", 2 is "key up".
    assert.deepEqual([down.bytes.slice(20, 26), up.bytes.slice(20, 26)], ['110008', '11000a']);
    await page.keyboard.up('KeyW');
  });

  it('sends nothing to the PC while another window is in front, and brings the game back', async () => {
    await button('Click to play').click();
    await page.getByText('to get your mouse back').waitFor();
    minimiseGame();
    await page.getByText('The window of Mafia II is minimised on your PC.').waitFor();
    await shot('minimised');
    const from = host.events.length;
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(700);
    assert.deepEqual(host.events.slice(from).filter(isKey), [], 'the key must not reach the window that is in front now');
    await page.getByText('is minimised on your PC').waitFor({ state: 'hidden' });
    await page.keyboard.press('KeyT');
    await host.waitForEvent('T in the game', isKey, from);
    await page.evaluate(() => document.exitPointerLock());

    minimiseGame();
    await button('Bring it back').click();
    await playing();
    assert.ok((await colours()) > 0.8, 'the picture should show the game again, and not the desktop');
  });

  it('fills the whole screen of the viewer with the game, and goes back', async () => {
    const player = page.getByRole('group', { name: 'Player for Mafia II' });
    const full = () => page.evaluate(() => ({ player: document.fullscreenElement?.getAttribute('aria-label') ?? null, locked: document.pointerLockElement?.tagName ?? null }));
    await page.mouse.move(600, 300);
    await button('Full screen (F)').click();
    await waitFor('the full screen', async () => (await full()).player === 'Player for Mafia II');
    const { width, height } = await player.boundingBox();
    const screen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.deepEqual({ width, height }, screen);
    await page.waitForTimeout(500);
    console.log('full screen', JSON.stringify({ ...screen, ...(await full()) }));
    await shot('fullscreen');
    await page.evaluate(() => document.exitPointerLock());
    await page.mouse.move(620, 320);
    await player.getByRole('button', { name: 'End session' }).waitFor();
    await shot('fullscreen-controls');
    await button('Leave full screen (F)').click();
    await waitFor('the page', async () => (await full()).player === null);
  });

  it('changes the quality while it runs', async () => {
    await page.mouse.move(600, 320);
    await button('Quality and readings').click();
    const smaller = page.getByLabel(/720/).first();
    await smaller.check();
    await shot('settings');
    await waitFor('a smaller picture', async () => (await picture()).height <= 720);
    console.log(JSON.stringify(await picture()));
    await button('Quality and readings').click();
  });

  it('comes back after the page is reloaded', async () => {
    await page.reload();
    await playing();
  });

  it('T20 ends the session a minute after the tab is closed, and saves the averages', async () => {
    const from = host.events.length;
    const closed = Date.now();
    await page.close();
    const end = await host.waitForEvent('the end', (e) => e.event === 'session' && ['ended', 'failed'].includes(e.status), from, 90_000);
    console.log(`ended after ${Math.round((Date.now() - closed) / 1000)} s:`, end.reason);
    assert.ok(Date.now() - closed < 70_000);
    const [session] = await waitFor('the averages', async () => {
      const found = await rows('SELECT status, avg_fps, avg_latency_ms FROM stream_sessions');
      return found[0].avg_fps !== null && found;
    });
    console.log(session);
    assert.equal(session.status, 'ended');
  });

  it('ends the session when the game is closed, and says why', async () => {
    page = await context.newPage();
    const from = host.events.length;
    await startSession();
    const { pid } = await host.waitForEvent('the game', (e) => e.event === 'game', from);
    await playing();
    process.kill(pid);
    await page.getByRole('heading', { name: 'This session is over' }).waitFor();
    await page.getByText('The game was closed').waitFor();
  });
});
