// T09: the gaming PC goes to sleep and wakes up. The laptop itself cannot sleep during a test, so the host app is
// frozen as a whole for 70 seconds: like in sleep, no timer and no network code of it runs, and the clock jumps.
// Start it with node --test tests/system/sleep.mjs after npm run build. It takes about 100 seconds.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const WINDOWS = process.platform === 'win32';
/** The server calls a PC offline after 45 seconds without a sign of life. */
const SLEEP_MS = 70_000;

let stack, ollama, host, browser, page;
const button = (name) => page.getByRole('button', { name, exact: true });

function freeze(pid, on) {
  if (!WINDOWS) return process.kill(pid, on ? 'SIGSTOP' : 'SIGCONT');
  const koffi = require('koffi');
  const kernel = koffi.load('kernel32.dll');
  const nt = koffi.load('ntdll.dll');
  const handle = kernel.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)')(0x0800, false, pid);
  const status = nt.func(`int __stdcall ${on ? 'NtSuspendProcess' : 'NtResumeProcess'}(intptr_t process)`)(handle);
  kernel.func('bool __stdcall CloseHandle(intptr_t handle)')(handle);
  assert.equal(status, 0, 'Windows did not freeze the host app');
}

async function ask(question, answer) {
  ollama.answer = () => ({ text: answer });
  await page.getByLabel('Your question').fill(question);
  await page.keyboard.press('Enter');
  await page.getByRole('log').getByText(answer).waitFor();
}

before(async () => {
  stack = await startStack();
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir() });
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (WINDOWS ? 'msedge' : 'chrome') });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(20_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Usaid');
  await page.getByLabel('Email').fill('sleep.test@example.com');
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
});

describe('T09 The PC sleeps and wakes up', { concurrency: false }, () => {
  it('is shown as offline while it sleeps, comes back by itself, and the open chat goes on', async () => {
    await page.goto(`${stack.webUrl}/chat`);
    await button('New chat').first().click();
    await ask('Are you awake?', 'Yes, I am awake.');
    const online = async () => (await stack.db.query('SELECT is_online FROM devices')).rows[0].is_online;
    assert.equal(await online(), true);

    const from = host.events.length;
    const asleep = Date.now();
    freeze(host.pid, true);
    try {
      await waitFor('the PC to be offline', async () => !(await online()), SLEEP_MS);
      console.log(`shown as offline after ${Math.round((Date.now() - asleep) / 1000)} s`);
      await new Promise((resolve) => setTimeout(resolve, SLEEP_MS - (Date.now() - asleep)));
    } finally {
      freeze(host.pid, false);
    }
    const awake = Date.now();
    await waitFor('the PC to be online', online, 60_000);
    console.log(`online again ${((Date.now() - awake) / 1000).toFixed(1)} s after waking up`);
    assert.ok(!host.events.slice(from).some((e) => e.event === 'pairing'), 'the PC asked for a new pairing');

    // The same chat, without a reload of the page.
    await waitFor('the chat to be ready', async () => page.getByLabel('Your question').isEnabled(), 30_000);
    await ask('And now?', 'Good morning.');
    await page.getByRole('log').getByText('Yes, I am awake.').waitFor();
  });
});
