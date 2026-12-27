// Telegram from linking to the last alert: the real server, website and host app, and a stand-in for Telegram itself.
// The messages of the user come to the server as Telegram sends them, over the webhook with its secret.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { startFakeOllama } from './fake-ollama.mjs';
import { startFakeTelegram } from './fake-telegram.mjs';
import { newDataDir, startHost } from './host.mjs';
import { ROOT, startStack, waitFor } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const SECRET = 'system-test-webhook-secret';
const CHAT = 4242;
let stack, ollama, telegram, host, browser, page;
const button = (name) => page.getByRole('button', { name, exact: true });
const alerts = () => telegram.sent.map(({ text }) => text);

async function webhook(text, { chat = CHAT, secret = SECRET } = {}) {
  const reply = await fetch(`${stack.apiUrl}/api/telegram/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: 1, message: { text, chat: { id: chat, type: 'private' } } }),
  });
  return reply.ok ? (await reply.json()).text : reply.status;
}

before(async () => {
  telegram = await startFakeTelegram();
  stack = await startStack({
    nodeArgs: ['--import', pathToFileURL(`${ROOT}/tests/system/fake-telegram-hook.mjs`).href],
    env: { FAKE_TELEGRAM_URL: telegram.url, TELEGRAM_BOT_TOKEN: '1:system-test', TELEGRAM_WEBHOOK_SECRET: SECRET },
  });
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir() });
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(20_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Usaid');
  await page.getByLabel('Email').fill('telegram.test@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password');
  await page.getByLabel('Password again').fill('a-long-test-password');
  await button('Create account').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  const { code } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code);
  await page.goto(`${stack.webUrl}/devices`);
  await page.getByLabel('Code from the PC').fill(code);
  await button('Pair PC').click();
  await page.getByText('Home gaming PC is paired and online').waitFor();
});

after(async () => {
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
  await telegram?.stop();
});

describe('Telegram, from linking to the last alert', { concurrency: false }, () => {
  it('links the chat with the code of the website, and the open page shows it', async () => {
    await page.goto(`${stack.webUrl}/rules`);
    await button('Link Telegram').click();
    const command = await page.getByText(/^\/start \d{6}$/).innerText();
    assert.equal(await page.getByRole('link', { name: 'Open the bot in Telegram' }).getAttribute('href'), `https://t.me/OwnstreamTestBot?start=${command.slice(7)}`);

    assert.equal(await webhook(command, { secret: 'wrong' }), 401);
    assert.match(await webhook('/status'), /not linked yet/);
    assert.match(await webhook(command), /^Linked\./);
    await page.getByText('Linked', { exact: true }).waitFor();
    assert.match(await webhook(command, { chat: 99 }), /wrong or has expired/, 'a code works once');
  });

  it('answers /status, and only to the linked chat', async () => {
    assert.equal(await webhook('/status'), 'Home gaming PC: online, AI mode\nNo session is running.');
    assert.match(await webhook('/status', { chat: 99 }), /not linked yet/);
  });

  it('sends the alerts that are turned on, and ends a session with /stop confirm', async () => {
    for (const name of [/PC goes offline/, /A session starts/, /A session ends/]) {
      await page.getByRole('switch', { name }).first().click();
      await page.waitForTimeout(400);
    }
    await waitFor('the three alerts', async () => (await stack.db.query('SELECT 1 FROM alert_rules WHERE enabled')).rows.length === 3);

    host.command({ cmd: 'add_game', game: { title: 'Mafia II', launch: 'steam', launchTarget: 'steam://rungameid/50130' } });
    await page.goto(`${stack.webUrl}/games`);
    await button('Play').click();
    await button('Switch and start').click();
    await page.waitForURL(/\/stream\//);
    await waitFor('the alert of the start', () => alerts().some((text) => /^A session started on Home gaming PC.*Mafia II/.test(text)));
    assert.match(await webhook('/status'), /Play mode\nSession running on Home gaming PC: Mafia II/);

    assert.match(await webhook('/stop'), /\/stop confirm/);
    assert.equal((await stack.db.query("SELECT 1 FROM stream_sessions WHERE status = 'active'")).rows.length, 1, 'nothing ends without "confirm"');
    assert.equal(await webhook('/stop confirm'), 'The session was ended.');
    await host.waitForEvent('the end', (e) => e.event === 'session' && e.status === 'ended');
    await waitFor('the alert of the end', () => alerts().some((text) => /^The stream on Home gaming PC.*Mafia II/.test(text)));
    assert.equal(await webhook('/stop confirm'), 'No session is running.');
  });

  it('T14 tells when the PC goes offline', async () => {
    await host.stop();
    await waitFor('the alert', () => alerts().some((text) => /Home gaming PC.*offline/i.test(text)), 100_000);
    assert.match(await webhook('/status'), /Home gaming PC: offline/);
    assert.ok(telegram.sent.every(({ chat_id }) => chat_id === CHAT));
    console.log(alerts().join('\n'));
  });
});
