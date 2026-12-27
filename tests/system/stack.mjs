// Starts everything one test run needs: an empty local database, the fake Supabase, the real server and
// the built website. Nothing here touches Neon, Supabase or the live site.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ANON_KEY, SERVICE_KEY, startFakeSupabase } from './fake-supabase.mjs';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const DATABASE = 'ownstream_system';

/** The docker compose Postgres, or the one of the CI job. Only a local address is accepted. */
const adminUrl = process.env.E2E_DATABASE_URL ?? 'postgresql://ownstream:ownstream@localhost:5432/ownstream';
if (!['localhost', '127.0.0.1'].includes(new URL(adminUrl).hostname)) throw new Error('System tests only run against a local Postgres');

async function freshDatabase() {
  const { Client } = require('pg');
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DATABASE}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${DATABASE}`;
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(readFileSync(`${ROOT}/db/neon_schema.sql`, 'utf8'));
  return { db, url: url.toString() };
}

/** Runs a program and keeps its output, so a failed test can show what it printed. */
export function run(name, command, args, options = {}) {
  const child = spawn(command, args, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], ...options, env: { ...process.env, ...options.env } });
  let output = '';
  const keep = (data) => {
    output = (output + data).slice(-20_000);
    if (process.env.SHOW_OUTPUT) process.stdout.write(`[${name}] ${data}`);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  return {
    child,
    output: () => output,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', resolve);
        child.kill();
      }),
  };
}

export async function waitFor(what, check, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
}

export async function startStack(options) {
  const stops = [];
  const stop = async () => {
    for (const stopOne of stops.splice(0).reverse()) await stopOne();
  };
  try {
    return { ...(await start(stops, options)), stop };
  } catch (error) {
    // Without this the programs that did start would keep the test run alive forever.
    await stop();
    throw error;
  }
}

/** nodeArgs and env change the server for one test, for example to put a stand-in for Telegram under it. */
async function start(stops, { serverPort = 3100, webPort = 4173, nodeArgs = [], env = {} } = {}) {
  const supabase = await startFakeSupabase();
  stops.push(() => supabase.stop());
  const { db, url: databaseUrl } = await freshDatabase();
  stops.push(() => db.end());
  const apiUrl = `http://localhost:${serverPort}`;
  const webUrl = `http://localhost:${webPort}`;

  const server = run('server', process.execPath, [...nodeArgs, 'apps/server/dist/main.js'], {
    env: {
      NODE_ENV: 'test',
      PORT: String(serverPort),
      PUBLIC_WEB_URL: webUrl,
      NEON_DATABASE_URL: databaseUrl,
      DB_SSL: 'false',
      SUPABASE_URL: supabase.url,
      SUPABASE_ANON_KEY: ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      DEVICE_TOKEN_PEPPER: 'system-test-pepper-system-test-pepper',
      RAWG_API_KEY: '',
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_WEBHOOK_SECRET: '',
      ...env,
    },
  });
  stops.push(server.stop);
  await waitFor('the server', async () => (await fetch(`${apiUrl}/api/health`)).ok).catch((error) => {
    throw new Error(`${error.message}\n${server.output()}`);
  });

  // Without --host, Vite may listen on the IPv6 address only, which Node does not try for "localhost" on Linux.
  const web = run('web', process.execPath, ['node_modules/vite/bin/vite.js', 'preview', 'apps/web', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort']);
  stops.push(web.stop);
  await waitFor('the website', async () => (await fetch(webUrl)).ok).catch((error) => {
    throw new Error(`${error.message}\n${web.output()}`);
  });

  return {
    apiUrl,
    webUrl,
    supabase,
    db,
    server,
    /** What docker-entrypoint.sh would write into env.js. */
    envJs: `window.__OWNSTREAM_ENV__ = ${JSON.stringify({ VITE_API_URL: apiUrl, VITE_SUPABASE_URL: supabase.url, VITE_SUPABASE_ANON_KEY: ANON_KEY })};`,
  };
}
