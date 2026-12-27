// A new account the way the live project makes it: only a Google address, and only with the code from the email.
// Supabase is the small fake, but the rule for the address is the real SQL of db/supabase_schema.sql.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, it } from 'node:test';
import { ROOT, startStack } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const PASSWORD = 'a-long-test-password';
const EMAIL = 'sign.up.test@students.au.edu.pk';
let stack, browser, page;

const rule = async (email) => (await stack.db.query('select public.only_google_addresses($1) as answer', [{ user: { email } }])).rows[0].answer;

before(async () => {
  stack = await startStack();
  const sql = readFileSync(`${ROOT}/db/supabase_schema.sql`, 'utf8').match(/create or replace function public\.only_google_addresses[\s\S]*?\$\$;/)[0];
  await stack.db.query(sql);
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  context.setDefaultTimeout(15_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
});

after(async () => {
  await browser?.close();
  await stack?.stop();
});

async function register(email) {
  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('New Person');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password again').fill(PASSWORD);
  // The button shows only its own field, and hides it again.
  const field = page.getByLabel('Password', { exact: true });
  await page.getByRole('button', { name: 'Show password' }).first().click();
  assert.equal(await field.getAttribute('type'), 'text');
  assert.equal(await page.getByLabel('Password again').getAttribute('type'), 'password');
  if (process.env.SCREENSHOTS) await page.screenshot({ path: join(process.env.SCREENSHOTS, 'password.png') });
  await page.getByRole('button', { name: 'Hide password' }).click();
  assert.equal(await field.getAttribute('type'), 'password');
  await page.getByRole('button', { name: 'Create account' }).click();
}

async function enter(code) {
  await page.getByLabel('Code from the email').fill(code);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
}

it('knows which addresses are kept by Google', async () => {
  for (const email of ['a@gmail.com', 'A.B+c@GMail.com', 'a@googlemail.com', '1@students.au.edu.pk']) assert.deepEqual(await rule(email), {}, email);
  for (const email of ['a@yahoo.com', 'a@au.edu.pk', 'a@gmail.com.evil.com', 'a@notgmail.com', 'a@gmailxcom', 'a@evil.com@gmail.com', 'a@gmail.com\n', '', null]) {
    assert.equal((await rule(email)).error?.http_code, 403, String(email));
  }
});

it('makes an account only for a Google address, and only with the code from the email', async () => {
  const { signUps, codes, users } = stack.supabase;
  const message = (await rule('a@yahoo.com')).error.message;
  signUps.confirm = true;
  signUps.refuse = (email) => (/@students\.au\.edu\.pk$/.test(email) ? null : message);

  await register('somebody@yahoo.com');
  await page.getByText(message).waitFor();
  assert.equal(users.size, 0);

  await register(EMAIL);
  await page.getByText(`We sent a code to ${EMAIL}`).waitFor();
  if (process.env.SCREENSHOTS) {
    mkdirSync(process.env.SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.SCREENSHOTS, 'code.png') });
  }
  await enter('000000');
  await page.getByText('This code is wrong or too old').waitFor();

  // Closing the page is no problem: signing in sends a new code, and the old one stops working.
  const oldCode = codes.get(EMAIL);
  await page.goto(`${stack.webUrl}/login`);
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Code from the email').waitFor();
  assert.notEqual(codes.get(EMAIL), oldCode);
  await enter(codes.get(EMAIL));
  await page.getByText('Connect your PC in three steps').waitFor();
});
