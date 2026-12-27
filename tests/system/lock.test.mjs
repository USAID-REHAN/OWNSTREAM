// The lock of the PC with the real server and the real host app: who can lock and unlock it. The covering of the
// screen itself is not part of this, because it would take over the PC that runs the test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const PASSWORD = 'a-long-test-password';
let stack, ollama, host, browser, page;
const dataDir = newDataDir();
const button = (name) => page.getByRole('button', { name, exact: true });

/** Sends one command and returns its answer. */
async function ask(command) {
  const from = host.events.length;
  host.command(command);
  return host.waitForEvent(command.cmd, (e) => e.event === 'command' && e.cmd === command.cmd, from);
}

before(async () => {
  stack = await startStack();
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir });
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
  const context = await browser.newContext();
  context.setDefaultTimeout(15_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Lock Test');
  await page.getByLabel('Email').fill('lock.test@example.com');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password again').fill(PASSWORD);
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

it('locks only with the password of the account, and the website goes on', async () => {
  const wrong = await ask({ cmd: 'lock', password: 'not the password' });
  assert.match(wrong.error, /not right/);
  assert.equal((await host.state()).lock.locked, false);

  assert.equal((await ask({ cmd: 'lock', password: PASSWORD })).ok, true);
  assert.match((await ask({ cmd: 'unpair' })).error, /locked/);

  // The sign in for the check must not end the one of the browser, and the PC still answers.
  await page.goto(`${stack.webUrl}/chat`);
  await button('New chat').first().click();
  await page.getByLabel('Your question').fill('Hello from another room');
  await page.keyboard.press('Enter');
  await page.getByText(/tokens per second/).waitFor();
});

it('is still locked after a restart of the app, and opens without the server', async () => {
  await host.stop();
  host = await startHost({ serverUrl: 'http://127.0.0.1:9', ollamaUrl: ollama.url, dataDir });
  await waitFor('the lock to be back', async () => (await host.state()).lock.locked);
  assert.match((await ask({ cmd: 'unlock', password: 'not the password' })).error, /not right/);
  assert.equal((await ask({ cmd: 'unlock', password: PASSWORD })).ok, true);
  assert.equal((await host.state()).lock.locked, false);
});

it('takes a new password after it was changed, and never shows or saves one', async () => {
  assert.equal((await ask({ cmd: 'lock' })).ok, true);
  await host.stop();
  [...stack.supabase.users.values()].find((user) => user.email === 'lock.test@example.com').password = 'another-long-password';
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir });
  await waitFor('the lock to be back', async () => (await host.state()).lock.locked);
  assert.equal((await ask({ cmd: 'unlock', password: 'another-long-password' })).ok, true);

  for (const password of [PASSWORD, 'another-long-password']) {
    assert.ok(!host.output().includes(password));
    assert.ok(!stack.server.output().includes(password));
    assert.ok(!readFileSync(join(dataDir, 'test-lock.txt'), 'utf8').includes(password));
  }
});
