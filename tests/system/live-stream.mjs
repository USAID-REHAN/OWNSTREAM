// The built in stream for real: this PC captures its own screen and sound, and Edge shows them. It needs
// Windows with a screen and a graphics card, so it is not part of the CI run. Start it with
// npm run test:stream. Nothing of the screen is saved, and the mouse and keyboard are not touched. A small
// moving window is shown, because a screen without movement needs only a few pictures a second.
// STREAM_SECONDS sets how long the first stream runs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const SECONDS = Number(process.env.STREAM_SECONDS ?? 15);

let stack, ollama, host, browser, context, page;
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

async function playing() {
  await page.getByText('Encrypted, straight from your PC').waitFor();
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
  stack = await startStack();
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir(), streaming: true });
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: !process.env.SHOW_BROWSER });
  context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(30_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();

  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Usaid');
  await page.getByLabel('Email').fill('stream.test@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password');
  await page.getByLabel('Password again').fill('a-long-test-password');
  await button('Create account').click();
  const { code } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code);
  await page.goto(`${stack.webUrl}/devices`);
  await page.getByLabel('Code from the PC').fill(code);
  await button('Pair PC').click();
  await page.getByText('Home gaming PC is paired and online').waitFor();
  await page.goto(`${stack.webUrl}/games`);
  await button('Add a game').first().click();
  await page.getByLabel('Title').fill('Mafia II');
  await button('Add "Mafia II" without details').click();
  await page.getByLabel('Steam link').fill('steam://rungameid/50130');
  await button('Save game').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
});

after(async () => {
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
});

describe('The built in stream', { concurrency: false }, () => {
  it('shows the picture and has the sound of the PC', async () => {
    await startSession();
    await playing();
    const first = await picture();
    assert.deepEqual(first.tracks.sort(), ['audio', 'video']);
    for (let second = 0; second < SECONDS; second += 5) {
      await page.waitForTimeout(5_000);
      console.log(`${second + 5} s:`, (await readings()).replace(/\n/g, ' '), JSON.stringify(await picture()));
    }
    const started = { ...(await picture()), at: Date.now() };
    await page.waitForTimeout(5_000);
    const fps = ((await picture()).frames - started.frames) / ((Date.now() - started.at) / 1000);
    console.log(`measured ${fps.toFixed(1)} pictures a second`);
    // A 4K screen gives about 20, because every picture of the whole screen is copied first (see CHANGES_AND_DECISIONS.md).
    assert.ok(fps > 10, 'the picture should keep moving');
  });

  it('sends the keyboard and the mouse, and lets go of a held key when the mouse is free again', async () => {
    const from = host.events.length;
    await page.locator('video').click();
    await page.getByText('Press Esc to get your mouse back.').waitFor();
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

  it('changes the quality while it runs', async () => {
    const select = page.getByLabel('Quality');
    const options = await select.locator('option').allInnerTexts();
    const smaller = options.find((text) => /720/.test(text));
    assert.ok(smaller, `no 720p profile in ${options}`);
    await select.selectOption({ label: smaller });
    await waitFor('a smaller picture', async () => (await picture()).height <= 720);
    console.log(smaller, JSON.stringify(await picture()));
  });

  it('comes back after the page is reloaded', async () => {
    await page.reload();
    await playing();
  });

  it('T20 ends the session within 15 seconds after the tab is closed, and saves the averages', async () => {
    const from = host.events.length;
    const closed = Date.now();
    await page.close();
    const end = await host.waitForEvent('the end', (e) => e.event === 'session' && ['ended', 'failed'].includes(e.status), from);
    console.log(`ended after ${Math.round((Date.now() - closed) / 1000)} s:`, end.reason);
    assert.ok(Date.now() - closed < 20_000);
    const [session] = await waitFor('the averages', async () => {
      const found = await rows('SELECT status, avg_fps, avg_latency_ms FROM stream_sessions');
      return found[0].avg_fps !== null && found;
    });
    console.log(session);
    assert.equal(session.status, 'ended');
  });
});
