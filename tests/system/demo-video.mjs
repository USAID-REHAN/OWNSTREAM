/* global clearInterval, localStorage, setInterval */
// Records the backup video of the demonstration: a scripted run through the real website, server and host app, with the
// real AI model and a real game of this PC. Only the login service is a stand-in (fake-supabase.mjs). Needs ffmpeg, Postgres (docker compose up -d postgres) and npm run build.
//   node tests/system/demo-video.mjs ai   out/1.mp4
//   node tests/system/demo-video.mjs game out/2.mp4 "D:\Games\Some Game\game.exe"
// THREE_D=1 also draws the 3D room of the website, which needs much more memory.
// The subtitles are part of the picture, below the website. KEYS are pressed in the game, as in real-game.mjs.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { startFakeOllama } from './fake-ollama.mjs';
import { newDataDir, startHost } from './host.mjs';
import { startStack, waitFor } from './stack.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const [part, out, program] = process.argv.slice(2);
if (!['ai', 'game'].includes(part) || !out) throw new Error('Usage: demo-video.mjs ai|game <file.mp4> [game.exe]');
const WIDTH = 1360;
const HEIGHT = 766;
const FPS = 25;
const NOTES = 'D:\\DemoNotes';
const folder = dirname(resolve(out));
const name = basename(out, '.mp4');
mkdirSync(folder, { recursive: true });

const kernel = require('koffi').load('kernel32.dll');
const memoryStatus = kernel.func('bool __stdcall GlobalMemoryStatusEx(void *status)');
const freeGb = () => {
  const status = Buffer.alloc(64);
  status.writeUInt32LE(64, 0);
  memoryStatus(status);
  return Number(status.readBigUInt64LE(32)) / 2 ** 30;
};

/** Writes the pictures of the page into a video, the last one again when nothing changed. */
async function record(page) {
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', join(folder, `${name}.raw.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const cdp = await page.context().newCDPSession(page);
  const lines = [];
  let picture = null;
  let written = 0;
  let from = 0;
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    picture = Buffer.from(data, 'base64');
    from ||= Date.now();
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: WIDTH, maxHeight: HEIGHT });
  const timer = setInterval(() => {
    if (!picture) return;
    for (const due = ((Date.now() - from) / 1000) * FPS; written < due; written++) encoder.stdin.write(picture);
  }, 20);
  const now = () => written / FPS;
  return {
    say(text) {
      if (lines.length) lines.at(-1).to = now();
      lines.push({ text, from: now(), to: now() });
      console.log(`${now().toFixed(0).padStart(4)} s  [${freeGb().toFixed(1)} GB free] ${text}`);
    },
    async finish() {
      lines.at(-1).to = now();
      clearInterval(timer);
      await cdp.send('Page.stopScreencast').catch(() => undefined);
      encoder.stdin.end();
      await new Promise((done) => encoder.once('exit', done));
      const time = (seconds) => new Date(Math.round(seconds * 100) * 10).toISOString().slice(12, 22);
      const events = lines.map((line) => `Dialogue: 0,${time(line.from)},${time(line.to)},S,,0,0,0,,${line.text}`);
      const style = 'Style: S,Segoe UI Semibold,25,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,40,40,20,1';
      const head = `[Script Info]\nPlayResX: ${WIDTH}\nPlayResY: ${HEIGHT + 74}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${style}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
      writeFileSync(join(folder, `${name}.ass`), head + events.join('\n'));
      const filter = `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT + 74}:0:0:color=0x0b0d14,subtitles=${name}.ass`;
      const burn = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${name}.raw.mp4`, '-vf', filter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', `${name}.mp4`], { cwd: folder, stdio: 'inherit' });
      await new Promise((done) => burn.once('exit', done));
      rmSync(join(folder, `${name}.raw.mp4`));
      rmSync(join(folder, `${name}.ass`));
      console.log(`${out}: ${now().toFixed(0)} s`);
    },
  };
}

let stack, ollama, host, browser, guard, film;
let madeNotes = false;
let lowest = Infinity;
const closeGame = () => {
  for (const { pid } of host?.events.filter((e) => e.event === 'game') ?? []) {
    try {
      process.kill(pid);
    } catch {
      // Already closed.
    }
  }
};

async function main() {
  stack = await startStack();
  // In the part with the AI the real Ollama answers. The game part needs its memory for the game.
  if (part === 'game') ollama = await startFakeOllama();
  if (part === 'game') process.env.OWNSTREAM_REAL_GAME = '1';
  host = await startHost({ serverUrl: stack.apiUrl, ollamaUrl: ollama?.url ?? 'http://127.0.0.1:11434', dataDir: newDataDir(), streaming: part === 'game' });
  guard = setInterval(() => {
    lowest = Math.min(lowest, freeGb());
    if (freeGb() > Number(process.env.MIN_FREE_GB ?? 1.2)) return;
    console.log(`GUARD: only ${freeGb().toFixed(1)} GB of memory left`);
    closeGame();
    host.command({ cmd: 'mode', mode: 'streaming' });
  }, 200);
  browser = await chromium.launch({ channel: 'msedge', args: [...(process.env.THREE_D ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : []), '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } });
  context.setDefaultTimeout(60_000);
  await context.route('**/env.js', (route) => route.fulfill({ contentType: 'text/javascript', body: stack.envJs }));
  // A browser without a window shows no pointer, so the page draws one.
  await context.addInitScript(() => {
    document.addEventListener('mousemove', ({ clientX, clientY }) => {
      let dot = document.getElementById('demo-pointer');
      if (!dot) {
        dot = document.createElement('div');
        dot.id = 'demo-pointer';
        dot.popover = 'manual';
        dot.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:2px solid #fff;width:16px;height:16px;border-radius:50%;background:#ff8a3dcc;pointer-events:none;overflow:hidden';
        document.body.append(dot);
      }
      if (document.pointerLockElement) return dot.hidePopover();
      dot.style.left = `${clientX - 9}px`;
      dot.style.top = `${clientY - 9}px`;
      // Shown again, so that it is above a dialog that opened in between.
      if (dot.matches(':popover-open')) dot.hidePopover();
      dot.showPopover();
    }, true);
  });
  const page = await context.newPage();
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const pause = (seconds) => page.waitForTimeout(seconds * 1000);
  const click = async (target) => {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
    await pause(0.35);
    await target.click();
  };
  const type = async (target, text) => {
    await click(target);
    await target.pressSequentially(text, { delay: 32 });
  };
  const card = (title, lines) =>
    page.goto('about:blank').then(() =>
      page.setContent(`<body style="margin:0;height:100vh;display:grid;place-content:center;gap:14px;text-align:center;background:radial-gradient(circle at 30% 20%,#16285e,#0b0d14 55%),#0b0d14;color:#f3f4fa;font:24px 'Segoe UI'"><h1 style="font-size:58px;margin:0 0 10px">${title}</h1>${lines.map((line) => `<p style="margin:0;color:#b9bfd6">${line}</p>`).join('')}`),
    );
  const register = async () => {
    await page.goto(`${stack.webUrl}/register`);
    await type(page.getByLabel('Your name'), 'Usaid');
    await type(page.getByLabel('Email'), 'demo@example.com');
    await type(page.getByLabel('Password', { exact: true }), 'a-long-test-password');
    await type(page.getByLabel('Password again'), 'a-long-test-password');
    await click(button('Create account'));
    await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  };
  const pair = async () => {
    const { code } = await host.waitForEvent('pairing', (e) => e.event === 'pairing' && e.code);
    await page.goto(`${stack.webUrl}/devices`);
    await type(page.getByLabel('Code from the PC'), code);
    await click(button('Pair PC'));
    await page.getByText('Home gaming PC is paired and online').waitFor();
    return code;
  };
  const addGame = async () => {
    host.command({ cmd: 'add_game', game: { title: 'Mafia: Definitive Edition', launch: 'exe', launchTarget: program ?? process.execPath } });
    await page.goto(`${stack.webUrl}/games`);
    await page.getByRole('heading', { name: 'Mafia: Definitive Edition', level: 1 }).waitFor();
  };

  if (part === 'ai') {
    // Fails when the folder exists, so nothing of somebody else is ever removed at the end.
    mkdirSync(NOTES);
    madeNotes = true;
    writeFileSync(join(NOTES, 'databases.txt'), 'A primary key identifies one row of a table. A foreign key points to the primary key of another table. An index makes reading faster and writing a little slower.');
    writeFileSync(join(NOTES, 'networks.txt'), 'TCP delivers data in order and sends lost packets again. UDP is faster but may lose packets, so live video uses it.');
    await card('Ownstream', ['Your own gaming PC as a private AI and game server, in any browser', 'M. Usaidullah Rehan and M. Bilal, BSCS 5A']);
    film = await record(page);
    film.say('Our own website, server and PC software, running on one PC. Only the login service is a local stand-in.');
    await pause(5);
    const newcomer = Date.now();
    film.say('A new user makes an account. On the live site, Supabase Auth does the logins.');
    await register();
    await pause(1.5);
    film.say('Pairing: the app on the PC shows a six digit code. It works once, for a few minutes.');
    await pair();
    await pause(3);
    film.say('The first page shows the PC live over WebSockets: processor, graphics card, memory, and its mode.');
    await page.goto(stack.webUrl);
    await page.getByRole('meter', { name: 'Processor' }).waitFor();
    await pause(8);

    film.say('AI chat: first a persona, which tells the model how to answer.');
    await page.goto(`${stack.webUrl}/chat`);
    await click(button('New chat').first());
    await click(button('Edit personas'));
    await click(button('New persona'));
    await type(page.getByRole('textbox', { name: 'Name' }), 'Exam coach');
    await type(page.getByLabel('Instructions for the AI'), 'Explain in three short points, with one example.');
    await click(button('Save persona'));
    await button('Edit Exam coach').waitFor();
    await click(button('Close'));
    await page.getByLabel('Persona').selectOption({ label: 'Exam coach' });
    film.say('The question is encrypted in the browser. The model runs on the graphics card of the PC, not in a cloud.');
    await type(page.getByLabel('Your question'), 'What is the difference between a primary key and a foreign key?');
    await page.keyboard.press('Enter');
    await page.getByText(/tokens per second/).first().waitFor({ timeout: 120_000 });
    console.log(`NEWCOMER: from the empty form to the end of the first AI answer: ${((Date.now() - newcomer) / 1000).toFixed(0)} s`);
    console.log(await page.getByText(/tokens per second/).first().innerText());
    film.say('The server passes on only encrypted text. The chat is saved on the PC, never in our database.');
    await pause(6);

    film.say('An agent task: the AI may read files in one folder, and has to ask before it writes.');
    await page.goto(`${stack.webUrl}/tasks`);
    await type(page.getByLabel('Title'), 'Summarise my notes');
    await type(page.getByLabel('What should it do?'), 'Read databases.txt. Then use write_note to save a file summary.md with a short summary.');
    await type(page.getByLabel('Folder on your PC'), NOTES);
    await page.getByRole('checkbox', { name: /Write notes/ }).check();
    await click(button('Start task'));
    const asks = await button('Approve').waitFor({ timeout: 90_000 }).then(() => true, () => false);
    console.log(asks ? 'the agent asked for approval' : 'the agent did not ask to write');
    if (asks) {
      film.say('It wants to write a note, and shows exactly what. Nothing is written until it is approved.');
      await pause(6);
      await click(button('Approve'));
      await pause(9);
    }

    film.say('Access rules: the PC may be used only at certain hours. Now it is outside of them.');
    await addGame();
    await page.goto(`${stack.webUrl}/rules`);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Karachi' }).format(new Date()));
    const at = (h) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
    await click(page.getByRole('switch', { name: 'Only at certain hours' }));
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('From').fill(at(hour + 2));
    await dialog.getByLabel('To').fill(at(hour + 4));
    await pause(1.5);
    await click(button('Save rule'));
    await dialog.waitFor({ state: 'hidden' });
    await page.goto(`${stack.webUrl}/games`);
    await click(button('Play'));
    await pause(3);
    await click(page.getByRole('button', { name: /^(Switch and start|Start)$/ }));
    await page.getByRole('dialog').getByRole('alert').waitFor();
    film.say('The server refuses the session and says why.');
    await pause(5);
    film.say('The account history keeps pairing, sessions, rule changes and everything that was refused.');
    await page.goto(`${stack.webUrl}/history`);
    await page.getByText('An access rule refused a session').waitFor();
    await pause(7);
    await film.finish();
    return;
  }

  // ---- The game
  await register();
  await pair();
  await page.evaluate(() => localStorage.setItem('ownstream.settings', JSON.stringify({ streamStats: true })));
  host.command({ cmd: 'set', preferences: { fitScreen: true } });
  await addGame();
  await pause(2);
  film = await record(page);
  film.say('Games are added only in the app on the PC. The website shows them and starts them.');
  await pause(5);
  await click(button('Play'));
  film.say('One graphics card cannot run a model and a game well together, so the PC leaves AI mode first.');
  await pause(5);
  await click(page.getByRole('button', { name: /^(Switch and start|Start)$/ }));
  await page.waitForURL(/\/stream\//);
  film.say('The real game starts on the PC. Only its window is sent, over encrypted WebRTC, never the desktop.');
  await button('Click to play').waitFor({ timeout: 90_000 });
  await pause(Number(process.env.WAIT ?? 18));
  film.say('A click gives the mouse and the keyboard to the game. Now Enter skips the intro.');
  await click(button('Click to play'));
  for (const key of (process.env.KEYS ?? 'Enter,Enter,Enter,Enter').split(',')) {
    await page.keyboard.press(key, { delay: 90 });
    await pause(6);
  }
  film.say('The menu of Mafia: Definitive Edition at Full HD. Frame rate, delay and speed are in the corner.');
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp']) {
    await page.keyboard.press(key, { delay: 90 });
    await pause(1.6);
  }
  film.say('The session ends. All keys are released, and the PC keeps the averages for the history.');
  await page.evaluate(() => document.exitPointerLock());
  await click(page.getByRole('button', { name: 'End session' }).first());
  await waitFor('the end of the session', async () => (await stack.db.query("SELECT 1 FROM stream_sessions WHERE status = 'ended'")).rows.length === 1);
  await pause(2);
  closeGame();
  await pause(4);

  film.say('The backend: 55 REST endpoints in Swagger, made by the server from its own code.');
  await page.goto(`${stack.apiUrl}/api/docs`);
  await page.locator('.opblock').first().waitFor();
  await pause(3);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 260);
    await pause(0.6);
  }
  film.say('Load balancing: nginx in front of two server copies that share their state in Redis. Measured with Docker.');
  await card('Two servers, one Redis', ['8 requests: 4 to server1, 4 to server2', '40 at once: 19 and 21', 'server2 stopped: server1 answers all, none fails', 'Pairing codes: 5 a minute allowed, counted over both copies', 'Redis stopped: the site stays up, 3 ms for a request']);
  await pause(9);
  film.say('Host JWTs last 15 minutes. A Bloom filter answers "surely not revoked" without a lookup.');
  await card('JWT and Bloom filter', ['The PC swaps its pairing token for a signed JWT of 15 minutes', 'A forged token is refused with 401', '10 000 revoked tokens fit into 18 KB, with 0.1 % false alarms', 'A "maybe" is checked in the exact list, so no good token is refused']);
  await pause(9);
  film.say('Thank you for watching.');
  await card('Ownstream', ['github.com/USAID-REHAN/OWNSTREAM', 'ownstream-7v2p.onrender.com']);
  await pause(4);
  await film.finish();
}

try {
  await main();
} catch (error) {
  console.log('FAILED', error.message.slice(0, 600));
  console.log(host?.events.slice(-10).map((e) => JSON.stringify(e)).join('\n'));
  await film?.finish().catch(() => undefined);
  process.exitCode = 1;
} finally {
  clearInterval(guard);
  closeGame();
  if (madeNotes) rmSync(NOTES, { recursive: true, force: true });
  await browser?.close();
  await host?.stop();
  await ollama?.stop();
  await stack?.stop();
  console.log(`least free memory: ${lowest.toFixed(1)} GB`);
}
