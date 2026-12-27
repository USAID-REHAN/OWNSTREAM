// Accounts and the admin, used the way a person uses them: sign up on the built website, make the account an
// admin with the real script, and look at the Admin page. Supabase is the small fake.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, it } from 'node:test';
import { SERVICE_KEY } from './fake-supabase.mjs';
import { run, startStack } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const PASSWORD = 'a-long-test-password';
let stack, browser;

before(async () => {
  stack = await startStack();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
});

after(async () => {
  await browser?.close();
  await stack?.stop();
});

/** Each person gets a browser of their own. */
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(15_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  return context.newPage();
}

async function signIn(page, email) {
  await page.goto(`${stack.webUrl}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: /Signed in as/ }).waitFor();
}

async function makeAdmin(...args) {
  const script = run('make-admin', process.execPath, ['apps/server/scripts/make-admin.mjs', ...args], { env: { SUPABASE_URL: stack.supabase.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY } });
  const code = await new Promise((resolve) => script.child.once('close', resolve));
  return { code, output: script.output() };
}

it('keeps an account, and gives the Admin page only to an admin', async () => {
  stack.supabase.addUser('boss@example.com', PASSWORD, 'Boss');
  const user = stack.supabase.addUser('user@example.com', PASSWORD, 'Normal User');
  await stack.db.query(`INSERT INTO devices (user_id, name) VALUES ($1, 'A PC')`, [user.id]);

  // A normal user has no menu item, and the address does not help either.
  const userPage = await newPage();
  await signIn(userPage, 'user@example.com');
  assert.equal(await userPage.getByRole('link', { name: 'Admin', exact: true }).count(), 0);
  await userPage.goto(`${stack.webUrl}/admin`);
  await userPage.getByText('Only an admin may do this').waitFor();

  const missing = await makeAdmin('nobody@example.com');
  assert.equal(missing.code, 1, missing.output);
  assert.match(missing.output, /There is no account/);
  const made = await makeAdmin('Boss@example.com');
  assert.equal(made.code, 0, made.output);
  assert.match(made.output, /now an admin/);

  const adminPage = await newPage();
  await signIn(adminPage, 'boss@example.com');
  await adminPage.getByRole('link', { name: 'Admin', exact: true }).click();
  const row = adminPage.getByRole('row', { name: /user@example\.com/ });
  await row.waitFor();
  assert.match(await row.innerText(), /Normal User[\s\S]*1\s+0\s+0\s+Yes/);
  if (process.env.SCREENSHOTS) {
    mkdirSync(process.env.SCREENSHOTS, { recursive: true });
    await adminPage.screenshot({ path: join(process.env.SCREENSHOTS, 'admin.png') });
  }

  // The role is checked on every request, so taking it away works before the login ends.
  assert.match((await makeAdmin('boss@example.com', '--remove')).output, /not an admin/);
  await adminPage.reload();
  await adminPage.getByText('Only an admin may do this').waitFor();
});
