// The setup of the host app on a PC that never had it: installs it, opens it, waits for a pairing code, opens it a
// second time, and removes it again. CI runs this on a fresh Windows machine.
//   node tests/system/installer.mjs apps/host/release/Ownstream-Host-Setup-0.4.0.exe
//   node tests/system/installer.mjs --app "apps/host/release/win-unpacked/Ownstream Host.exe"   only opens the app
// A PC that already has the app is refused, because the setup would replace it. SHOTS=<folder> saves a picture.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { waitFor } from './stack.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const CODE = '481592';
const DEBUG_PORT = 9377;
const APP = 'Ownstream Host.exe';
const [first, second] = process.argv.slice(2);
const onlyApp = first === '--app';
const file = resolve((onlyApp ? second : first) ?? '');
if (process.platform !== 'win32') throw new Error('The host app runs only on Windows');
if (!file.endsWith('.exe') || !existsSync(file)) throw new Error('Give the path of the setup file');

const folder = mkdtempSync(join(tmpdir(), 'ownstream-setup-'));
const installed = join(folder, 'Ownstream Host');
const dataDir = join(folder, 'data');
mkdirSync(dataDir);

/** Whether the Windows list of installed apps has it. The name there ends with the version, "Ownstream Host 1.0.0". */
const listed = () => {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
  // reg ends with 1 when it finds nothing.
  const { stdout, status } = spawnSync('reg', ['query', key, '/s', '/f', 'Ownstream Host', '/d'], { encoding: 'utf8' });
  if (status !== 0 && status !== 1) throw new Error('The Windows list of apps could not be read');
  return /DisplayName\s+REG_SZ\s+Ownstream Host\b/.test(stdout);
};

/** Answers like the server until somebody enters the code, which nobody does here. */
const server = createServer((request, response) => {
  request.resume();
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  const body = request.url === '/api/host/pairing-code' ? { code: CODE, pairingSecret: 'secret', expiresAt, pollIntervalSeconds: 3 } : { status: 'pending', expiresAt };
  response.writeHead(request.method === 'POST' ? 201 : 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));

async function openApp(program, name) {
  const app = spawn(program, [`--remote-debugging-port=${DEBUG_PORT}`], {
    env: { ...process.env, OWNSTREAM_SERVER_URL: `http://127.0.0.1:${server.address().port}`, OWNSTREAM_DATA_DIR: dataDir, OLLAMA_URL: 'http://127.0.0.1:9' },
    stdio: 'ignore',
  });
  const from = Date.now();
  let browser;
  try {
    browser = await waitFor('the app to start', () => chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`), 60_000);
    const page = await waitFor('its window', () => browser.contexts()[0]?.pages().find((one) => one.url().includes('index.html')), 30_000);
    await waitFor('the pairing code', async () => (await page.locator('#code').innerText()).replace(/\D/g, '') === CODE, 30_000);
    console.log(`${name}: the pairing code was there after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    if (process.env.SHOTS) {
      mkdirSync(process.env.SHOTS, { recursive: true });
      await page.waitForTimeout(2_000);
      await page.screenshot({ path: join(process.env.SHOTS, `${name.replaceAll(' ', '-')}.png`) });
    }
  } finally {
    await browser?.close();
    app.kill();
    await waitFor('the app to close', () => app.exitCode !== null || app.signalCode !== null);
  }
  assert.ok(readdirSync(dataDir).includes('ownstream.db'), 'the app keeps its data in its own folder');
}

try {
  if (onlyApp) await openApp(file, 'packaged app');
  else {
    if (listed()) throw new Error('Ownstream Host is already installed on this PC. This test is for a PC without it');
    console.log(`setup file: ${(statSync(file).size / 2 ** 20).toFixed(0)} MB`);
    const from = Date.now();
    // Windows wants /D= as the last argument and without quotes.
    execFileSync(file, ['/S', '/currentuser', `/D=${installed}`], { windowsVerbatimArguments: true });
    await waitFor('the installed files', () => existsSync(join(installed, APP)), 60_000);
    await waitFor('the entry in the Windows list of apps', listed, 30_000);
    console.log(`installed in ${((Date.now() - from) / 1000).toFixed(0)} s, and in the Windows list of apps`);
    await openApp(join(installed, APP), 'first start');
    await openApp(join(installed, APP), 'second start');
    const uninstaller = readdirSync(installed).find((name) => /^Uninstall .*\.exe$/.test(name));
    assert.ok(uninstaller, 'there is an uninstaller');
    execFileSync(join(installed, uninstaller), ['/S', '/currentuser']);
    await waitFor('the app to be removed', () => !existsSync(join(installed, APP)), 60_000);
    await waitFor('the entry to leave the Windows list of apps', () => !listed(), 30_000);
    console.log('removed again, without anything left in the list of apps');
  }
  console.log('PASSED');
} finally {
  server.close();
}
