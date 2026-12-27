// The whole system on one PC, used the way a person uses it: the built website in a real browser, the real
// server with a local Postgres, and the real host app. Only Supabase and Ollama are replaced by small fakes.
// The numbers (T01, ...) are the test cases of the Implementation Plan, section 16.2.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { ROOT, startStack, waitFor } from './stack.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const EMAIL = 'system.test@example.com';
const PASSWORD = 'a-long-test-password';
const SECRET_QUESTION = 'Please explain the purple elephant protocol';
const SECRET_ANSWER = 'The **purple elephant** answer comes from your own PC.';

let stack, ollama, host, browser, page, pairingCode;

/** Pictures for the user guide: SCREENSHOTS=some/folder npm run test:system */
const shoot = async (name, options = {}) => {
  if (!process.env.SCREENSHOTS) return;
  mkdirSync(process.env.SCREENSHOTS, { recursive: true });
  // The camera of the 3D room needs a moment to arrive.
  await page.waitForTimeout(options.fullPage ? 300 : 3_500);
  await page.screenshot({ path: join(process.env.SCREENSHOTS, `${name}.png`), ...options });
};
const open = (path) => page.goto(`${stack.webUrl}${path}`);
const button = (name) => page.getByRole('button', { name, exact: true });
const see = (text) => page.getByText(text).first().waitFor();
const rows = async (sql, ...values) => (await stack.db.query(sql, values)).rows;

before(async () => {
  stack = await startStack();
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir() });
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'),
    // A browser without a window draws no 3D unless it is told to use the graphics card. The tests do not need it.
    args: process.env.SCREENSHOTS ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [],
  });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(20_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
  page.on('pageerror', (error) => console.error('Error on the page:', error));
});

after(async () => {
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
});

/** For the pictures only: the test server has no RAWG key, so the covers and a few more games are put in by hand. */
async function dressLibrary() {
  if (!process.env.SCREENSHOTS) return;
  const cover = (id) => `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900_2x.jpg`;
  const more = [
    ['Cyberpunk 2077', 1091500, 'Role-playing', '2020-12-10'],
    ['Days Gone', 1259420, 'Action', '2019-04-26'],
    ['Grand Theft Auto IV', 12210, 'Action', '2008-04-29'],
    ['Hades', 1145360, 'Role-playing', '2020-09-17'],
    ['Red Dead Redemption 2', 1174180, 'Adventure', '2018-10-26'],
  ];
  await stack.db.query(`UPDATE games SET cover_url = $1, genres = '{Action}', released = '2010-08-23'`, [cover(50130)]);
  for (const [title, id, genre, released] of more) {
    await stack.db.query(
      `INSERT INTO games (user_id, title, cover_url, genres, released, launch, launch_target) SELECT user_id, $1, $2, ARRAY[$3], $4, 'steam', $5 FROM games LIMIT 1`,
      [title, cover(id), genre, released, `steam://rungameid/${id}`],
    );
  }
  await open('/games');
  await button('Next game').click();
  await page.getByRole('button', { name: /^Mafia II/ }).click();
  await page.waitForTimeout(2_000);
}

/** What the page and the programs said, for a test that failed. */
afterEach(async (test) => {
  if (test.passed !== false && !test.error) return;
  await page?.screenshot({ path: join(tmpdir(), `ownstream-failed-${test.name.slice(0, 20).replace(/\W+/g, '-')}.png`) }).catch(() => undefined);
  console.error(`--- ${test.name}\npage: ${page?.url()}\n${await page?.locator('main, dialog[open]').allInnerTexts().catch(() => '')}`);
  console.error(`host: ${JSON.stringify(host?.events.slice(-12))}`);
});

describe('Ownstream, from register to delete account', { concurrency: false }, () => {
  it('lets only the website read the API and the realtime connection, and sends the security headers', async () => {
    const from = (path, origin) => fetch(`${stack.apiUrl}${path}`, { headers: { Origin: origin } });
    for (const path of ['/api/health', '/socket.io/?EIO=4&transport=polling']) {
      for (const origin of [stack.webUrl, 'https://evil.example']) {
        const reply = await from(path, origin);
        assert.equal(reply.status, 200);
        // A browser gives the reply to a page only when this header names the page's own address.
        assert.equal(reply.headers.get('access-control-allow-origin'), stack.webUrl, path);
      }
    }
    const { headers } = await from('/api/health', stack.webUrl);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.match(headers.get('strict-transport-security') ?? '', /max-age/);
    assert.ok(headers.get('content-security-policy'));
    assert.equal(headers.get('x-powered-by'), null);
  });

  it('T01 registers, refuses a wrong password and logs in', async () => {
    await open('/register');
    await page.getByLabel('Your name').fill('Usaid');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Password again').fill(PASSWORD);
    await button('Create account').click();
    await see('Connect your PC in three steps');

    await open('/settings');
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Account', exact: true }).click();
    await button('Sign out').click();
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    await shoot('01-sign-in');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password');
    await button('Sign in').click();
    await see('The email or the password is wrong.');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await button('Sign in').click();
    await see('Signed in as');
    await open('/');
    await see('Connect your PC in three steps');
    await shoot('02-dashboard-first-steps');
  });

  it('T02 pairs the PC with the code it shows, and it appears online', async () => {
    ({ code: pairingCode } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code));
    assert.match(pairingCode, /^\d{6}$/);
    await open('/devices');
    await page.getByLabel('Code from the PC').fill(pairingCode);
    await shoot('03-pair-a-pc');
    await button('Pair PC').click();
    await see('Home gaming PC is paired and online');
    await host.waitForEvent('connected', (e) => e.event === 'connected');
    await shoot('04-devices');
  });

  it('T03 refuses the same code a second time', async () => {
    await page.reload();
    await page.getByLabel('Code from the PC').fill(pairingCode);
    await button('Pair PC').click();
    await page.getByRole('alert').first().waitFor();
    assert.equal((await rows('SELECT id FROM devices')).length, 1);
  });

  it('shows live readings on the first page', async () => {
    await open('/');
    await page.getByRole('meter', { name: 'Processor' }).waitFor();
    await waitFor('a reading', async () => /\d/.test((await page.getByRole('meter', { name: 'Memory' }).getAttribute('aria-valuetext')) ?? ''));
    await shoot('05-dashboard');
  });

  it('T11 answers a chat with a persona and keeps the text on the PC only', async () => {
    ollama.answer = () => ({ text: SECRET_ANSWER });
    await open('/chat');
    await button('New chat').first().click();
    await button('Edit personas').click();
    await button('New persona').click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Exam coach');
    await page.getByLabel('Instructions for the AI').fill('Explain everything step by step.');
    await button('Save persona').click();
    await button('Edit Exam coach').waitFor();
    await shoot('06-personas');
    await button('Close').click();

    await page.getByLabel('Persona').selectOption({ label: 'Exam coach' });
    await page.getByLabel('Your question').fill(SECRET_QUESTION);
    await page.keyboard.press('Enter');
    await page.getByRole('log').getByText('purple elephant', { exact: true }).waitFor();
    await see(/tokens per second/);
    await shoot('07-chat');

    const [call] = ollama.chats;
    assert.equal(call.messages[0].role, 'system');
    assert.match(call.messages[0].content, /step by step/);
    assert.equal(call.messages.at(-1).content, SECRET_QUESTION);
    // The host has the text ...
    await page.reload();
    await page.getByRole('log').getByText(SECRET_QUESTION).waitFor();
    // ... and the server has not.
    const tables = (await rows("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")).map((r) => r.table_name);
    for (const table of tables) {
      const saved = JSON.stringify(await rows(`SELECT * FROM "${table}"`));
      assert.doesNotMatch(saved, /purple elephant (protocol|answer)/i, `${table} holds chat text`);
    }
  });

  it('shows the same safety code in the browser and on the PC', async () => {
    const { safetyCodes } = await host.state();
    assert.equal(safetyCodes.length, 1);
    const digits = (await page.getByRole('banner').or(page.locator('body')).first().innerText()).replace(/\s/g, '');
    assert.ok(digits.includes(safetyCodes[0].replace(/\s/g, '')), `the page does not show ${safetyCodes[0]}`);
  });

  it('T21 writes no chat text to the server log', () => {
    const log = stack.server.output();
    assert.match(log, /Nest application successfully started/, 'the log of the server was read');
    assert.doesNotMatch(log, /purple|elephant/i);
  });

  // The agent accepts only a Windows folder such as D:\Notes, so this one cannot run on the Linux machine of the CI.
  const windowsOnly = process.platform !== 'win32' && 'the agent works only with Windows folders';
  it('T12 and T13 lets the agent write only after approval, and never outside its folder', { skip: windowsOnly }, async (test) => {
    // Not in the temp folder: on Windows that is inside AppData, where the agent is not allowed.
    const folder = mkdtempSync(join(ROOT, 'tests/system/.work-'));
    test.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, 'exam.txt'), 'Chapter 1: primary keys.');
    const outside = join(folder, '..', 'ownstream-escaped.md');
    const steps = [
      { tool: ['read_file', { path: 'exam.txt' }] },
      { tool: ['write_note', { path: '..\\ownstream-escaped.md', content: 'I got out' }] },
      { tool: ['write_note', { path: 'summary.md', content: 'Primary keys identify a row.' }] },
      { text: 'I wrote summary.md with the main points.' },
    ];
    ollama.answer = () => steps.shift() ?? { text: 'Done.' };

    await open('/tasks');
    await page.getByLabel('Title').fill('Summarise my notes');
    await page.getByLabel('What should it do?').fill('Read exam.txt and write a summary.');
    await page.getByLabel('Folder on your PC').fill(folder);
    await page.getByRole('checkbox', { name: /Write notes/ }).check();
    await button('Start task').click();

    await see('Primary keys identify a row.');
    assert.equal(existsSync(join(folder, 'summary.md')), false, 'written before the approval');
    await shoot('08-agent-approval');
    await button('Approve').click();
    await see('I wrote summary.md with the main points.');
    await shoot('09-agent-done');

    assert.match(readFileSync(join(folder, 'summary.md'), 'utf8'), /Primary keys identify a row/);
    assert.equal(existsSync(outside), false, 'the agent left its folder');
    const [task] = await rows('SELECT status FROM agent_tasks');
    assert.equal(task.status, 'done');

    // FR-10: the refused step is in the history of the account, without the name of the file.
    await open('/history');
    await see('The PC stopped the agent from leaving its folder');
    await see('A step of the agent was approved');
    await shoot('18-history');
    assert.doesNotMatch(JSON.stringify(await rows('SELECT * FROM audit_log')), /escaped|summary\.md/);
  });

  it('T07 and T08 shows a game that was added on the PC, and starts it there', async () => {
    await open('/games');
    await see('Your games belong here');
    assert.equal(await page.getByRole('button', { name: /add/i }).count(), 0, 'games are added only on the PC');
    host.command({ cmd: 'add_game', game: { title: 'Mafia II', launch: 'steam', launchTarget: 'steam://rungameid/50130' } });
    // The open page shows it without a reload.
    await page.getByRole('heading', { name: 'Mafia II', level: 1 }).waitFor();
    await dressLibrary();
    await shoot('10-games');

    const from = host.events.length;
    await button('Play').click();
    await see('Anyone who is signed in to your account can start and control your games');
    await shoot('11-start-game');
    await button('Switch and start').click();
    await page.waitForURL(/\/stream\//);
    const launch = await host.waitForEvent('launch', (e) => e.event === 'launch', from);
    assert.deepEqual(launch, { event: 'launch', how: 'link', target: 'steam://rungameid/50130' });
    await waitFor('the session in the database', async () => (await rows("SELECT 1 FROM stream_sessions WHERE status = 'active'")).length === 1);
  });

  it('T10 asks before AI mode ends an open session, then loads the model', async () => {
    assert.equal(ollama.loaded.size, 0);
    await open('/');
    await page.getByRole('radio', { name: 'AI' }).click();
    await shoot('12-mode-change');
    await button('End session and switch').click();
    await waitFor('AI mode', async () => (await host.state()).mode === 'ai');
    const [session] = await rows('SELECT status FROM stream_sessions');
    assert.equal(session.status, 'ended');
    await waitFor('the model', () => ollama.loaded.has('qwen2.5:3b'));
    await open('/stream');
    await see('Mafia II');
    await shoot('13-history');
  });

  it('T15 refuses a session outside the allowed hours', async () => {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Karachi' }).format(new Date()));
    const at = (h) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
    await open('/rules');
    await page.getByRole('switch', { name: 'Only at certain hours' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('From').fill(at(hour + 2));
    await dialog.getByLabel('To').fill(at(hour + 4));
    await button('Save rule').click();
    await dialog.waitFor({ state: 'hidden' });
    await waitFor('the rule', async () => (await rows('SELECT 1 FROM access_rules WHERE enabled')).length === 1);
    await shoot('14-rules');

    await open('/games');
    await button('Play').click();
    await button('Switch and start').click();
    await page.getByRole('dialog').getByRole('alert').waitFor();
    assert.match(await page.getByRole('dialog').getByRole('alert').innerText(), /allowed/i);
    await shoot('15-refused');
  });

  it('T09 and T14 shows when the PC goes offline, and it comes back by itself', async () => {
    const { dataDir } = host;
    await host.stop();
    await open('/devices');
    await see('Offline');
    host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir });
    await host.waitForEvent('connected', (e) => e.event === 'connected');
    await see('Online');
    assert.ok(!host.events.some((e) => e.event === 'pairing'), 'the PC asked for a new pairing');
  });

  it('fits a phone screen without scrolling sideways', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of ['/', '/devices', '/games', '/stream', '/chat', '/tasks', '/rules', '/history', '/settings']) {
      await open(path);
      await page.getByRole('heading', { level: 1 }).waitFor();
      await page.waitForTimeout(400);
      const { wide, view } = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
      assert.ok(wide <= view, `${path} is ${wide} px wide on a ${view} px screen`);
      await shoot(`phone${path.replaceAll('/', '-')}`);
    }
    await page.setViewportSize({ width: 1360, height: 850 });
  });

  it('T18 deletes the account everywhere and forgets it on the PC', async () => {
    await open('/settings');
    await shoot('16-settings', { fullPage: true });
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Account', exact: true }).click();
    await button('Delete my account').click();
    await page.getByRole('dialog').getByRole('textbox').fill('DELETE');
    await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();

    assert.equal(stack.supabase.users.size, 0);
    assert.equal(stack.supabase.profiles.size, 0);
    for (const table of ['devices', 'games', 'stream_profiles', 'stream_sessions', 'conversations', 'personas', 'agent_tasks', 'alert_rules', 'access_rules']) {
      assert.deepEqual(await rows(`SELECT * FROM ${table}`), [], `${table} is not empty`);
    }
    // The PC loses its access at once and shows a new pairing code.
    await host.waitForEvent('pairing', (e) => e.event === 'pairing');
    const local = readFileSync(join(host.dataDir, 'ownstream.db')).toString('latin1');
    assert.doesNotMatch(local, /purple elephant/, 'the old chats are still on the PC');
  });
});
