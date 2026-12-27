// The chat page in a real browser: it scrolls inside the window, answers can be copied, and files are real files.
/* global navigator, innerHeight, innerWidth, scrollY */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, it } from 'node:test';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const FILES = process.env.CHAT_FILES;
const PLAN = `# Study plan

Learn **keys**, *joins* and \`SELECT\` → then rest 🎉. See [the guide](https://example.com/guide).

## Week 1

- Monday
  - Read chapter 1
  - Write notes
- Tuesday

1. Open the book
2. Answer the questions

| Day | Topic | Hours |
|---|---|---|
| Monday | Primary and foreign keys | 2 |
| Tuesday | Joins | 3 |

\`\`\`sql
SELECT name
  FROM students;
\`\`\`

> Sleep well before the exam.`;
const PAGE = '<!DOCTYPE html>\n<html><head><title>Cat shop</title></head><body><h1>Cats</h1></body></html>';
let stack, ollama, host, browser, page;
const button = (name) => page.getByRole('button', { name, exact: true });

before(async () => {
  stack = await startStack();
  ollama = await startFakeOllama();
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama.url, dataDir: newDataDir() });
  // Test browsers hide the scroll bars, and one of the tests is about them.
  browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] });
  context.setDefaultTimeout(15_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  page = await context.newPage();
  await page.goto(`${stack.webUrl}/register`);
  await page.getByLabel('Your name').fill('Chat Test');
  await page.getByLabel('Email').fill('chat.test@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password');
  await page.getByLabel('Password again').fill('a-long-test-password');
  await button('Create account').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  const { code } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code);
  await page.goto(`${stack.webUrl}/devices`);
  await page.getByLabel('Code from the PC').fill(code);
  await button('Pair PC').click();
  await page.getByText('Home gaming PC is paired and online').waitFor();
  await page.goto(`${stack.webUrl}/chat`);
  await button('New chat').first().click();
});

after(async () => {
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
});

async function ask(question, answer) {
  ollama.answer = () => ({ text: answer });
  const done = await page.getByText(/tokens per second/).count();
  await page.getByLabel('Your question').fill(question);
  await page.keyboard.press('Enter');
  await page.getByText(/tokens per second/).nth(done).waitFor();
}

const sizes = () =>
  page.evaluate(() => {
    const log = document.querySelector('[role=log]');
    const field = document.querySelector('#question').getBoundingClientRect();
    return { pageScrolls: document.documentElement.scrollHeight - innerHeight, scrollY, logScrolls: log.scrollHeight - log.clientHeight, bar: log.offsetWidth - log.clientWidth, field: field.bottom <= innerHeight && field.top >= 0 };
  });

it('scrolls the messages and not the page, in a normal and in a low window', async () => {
  await ask('Tell me a long story', Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} of a story that is long enough to need a scroll bar.`).join('\n\n'));
  for (const height of [850, 650]) {
    await page.setViewportSize({ width: 1360, height });
    const now = await sizes();
    assert.ok(now.pageScrolls <= 0, `the page is ${now.pageScrolls} px too high in a window of ${height}`);
    assert.ok(now.logScrolls > 500, 'the messages have a scroll bar of their own');
    assert.ok(now.bar >= 8, `the scroll bar is ${now.bar} px wide`);
    assert.ok(now.field, 'the question field is in view');
  }
  await page.setViewportSize({ width: 1360, height: 850 });

  const log = page.getByRole('log');
  await log.hover();
  await page.mouse.wheel(0, -100_000);
  await page.getByText('Paragraph 1 of a story', { exact: false }).first().waitFor();
  await page.waitForFunction(() => document.querySelector('[role=log]').scrollTop === 0);
  if (FILES) await page.screenshot({ path: join(FILES, 'chat-scroll.png') });
  // At its end the wheel does not move the page instead.
  await page.mouse.wheel(0, 100_000);
  await page.mouse.wheel(0, 100_000);
  assert.equal((await sizes()).scrollY, 0);

  for (const width of [900, 390]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok((await sizes()).logScrolls > 500, `also in a window of ${width}`);
    // Scrolling on over the messages has to reach the question field.
    await log.hover();
    for (let i = 0; i < 12 && !(await sizes()).field; i++) {
      await page.mouse.wheel(0, 2_000);
      await page.waitForTimeout(150);
    }
    assert.ok((await sizes()).field, `the question field can be reached in a window of ${width}`);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than a phone');
  if (FILES) await page.screenshot({ path: join(FILES, 'chat-phone.png') });
  await page.setViewportSize({ width: 1360, height: 850 });
});

it('copies an answer with its look, and code without anything else', async () => {
  await ask('Make me a study plan as a PDF and a Word file', PLAN);
  assert.match(ollama.chats.at(-1).messages[0].content, /turns your answer to the next message into a file/);
  assert.doesNotMatch(ollama.chats.at(-1).messages.at(-1).content, /turns your answer/, 'the saved question stays as it was written');

  await button('Copy answer').last().click();
  await button('Copied').waitFor();
  const [text, html] = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    return Promise.all(['text/plain', 'text/html'].map(async (type) => (await item.getType(type)).text()));
  });
  assert.match(text, /^Study plan\r?\n=+/);
  assert.match(html, /<h2[^>]*>Week 1<\/h2>/);
  await button('Copied').waitFor({ state: 'detached' });
  await button('Copy code').last().click();
  await button('Copied').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, ''), 'SELECT name\n  FROM students;');
});

async function download(name) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(name).last().click()]);
  if (FILES) {
    mkdirSync(FILES, { recursive: true });
    await file.saveAs(join(FILES, file.suggestedFilename()));
  }
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

it('gives real files, made without any request to a server', async () => {
  if (FILES) await page.screenshot({ path: join(FILES, 'chat-files.png') });
  const sent = [];
  page.on('request', (request) => request.method() !== 'GET' && sent.push(request.url()));

  const pdf = await download('Download Study plan.pdf');
  assert.equal(pdf.name, 'Study plan.pdf');
  assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
  const word = await download('Download Study plan.docx');
  assert.equal(word.bytes.subarray(0, 2).toString(), 'PK');

  await button('Download as').last().click();
  assert.match((await download('Download as Text')).bytes.toString(), /- Monday\r\n {2}- Read chapter 1/);
  assert.match((await download('Download as HTML')).bytes.toString(), /<td dir="auto">Primary and foreign keys<\/td>/);

  await ask('Create an html file for a cat shop', `\`\`\`html\n${PAGE}\n\`\`\``);
  assert.equal((await download('Download Cat shop.html')).bytes.toString(), PAGE);
  assert.deepEqual(sent.filter((url) => !url.includes('/socket.io/')), []);
});

it('still knows after a reload which answer was a file', async () => {
  await page.reload();
  await button('Download Study plan.pdf').waitFor();
});
