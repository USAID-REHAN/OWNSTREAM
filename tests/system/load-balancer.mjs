// The two server copies behind nginx with Redis, from docker-compose.yml. Start them first:
//   LB_PORT=3080 docker compose up -d --build        (PowerShell: $env:LB_PORT=3080; docker compose up -d --build)
//   node tests/system/load-balancer.mjs http://localhost:3080
// It stops server2 and Redis for a moment and starts them again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { waitFor } from './stack.mjs';

const url = process.argv[2] ?? 'http://localhost:3080';
if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('This test is only for the Docker setup on this PC');
const compose = (...args) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const servedBy = async () => {
  const reply = await fetch(`${url}/api/health`);
  assert.equal(reply.status, 200);
  await reply.arrayBuffer();
  return reply.headers.get('x-served-by');
};
const count = (names) => names.reduce((sum, name) => ({ ...sum, [name]: (sum[name] ?? 0) + 1 }), {});
const inARow = async (times) => {
  const names = [];
  for (let i = 0; i < times; i++) names.push(await servedBy());
  return count(names);
};
const ok = (what, result) => console.log(`ok    ${what}: ${typeof result === 'string' ? result : JSON.stringify(result)}`);

const serial = await inARow(8);
assert.deepEqual(serial, { server1: 4, server2: 4 });
ok('8 requests one after the other', serial);

const together = count(await Promise.all(Array.from({ length: 40 }, servedBy)));
assert.ok(Math.min(together.server1, together.server2) >= 15, JSON.stringify(together));
ok('40 requests at the same time', together);

compose('stop', 'server2');
try {
  const alone = await inARow(8);
  assert.deepEqual(alone, { server1: 8 });
  ok('server2 stopped, 8 requests', alone);
} finally {
  compose('start', 'server2');
}
await waitFor('server2 to come back', async () => (await inARow(4)).server2 >= 1, 60_000);
ok('server2 started again', 'it gets requests again');

const codes = [];
for (let i = 0; i < 12; i++) {
  const reply = await fetch(`${url}/api/host/pairing-code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"hostName":"Load test"}' });
  codes.push({ status: reply.status, server: reply.headers.get('x-served-by') });
}
const accepted = codes.filter((code) => code.status === 201);
assert.equal(accepted.length, 5);
assert.equal(new Set(codes.map((code) => code.server)).size, 2);
ok('12 pairing codes, the limit is 5 a minute for both copies together', count(codes.map((code) => String(code.status))));

for (const path of ['/api/devices', '/api/audit-log', '/api/games']) assert.equal((await fetch(`${url}${path}`)).status, 401, path);
assert.equal((await fetch(`${url}/api/devices`, { headers: { Authorization: 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.' } })).status, 401);
ok('without a login, and with a forged JWT', 'refused (401)');

const document = await (await fetch(`${url}/api/docs-json`)).json();
const endpoints = Object.values(document.paths).reduce((sum, path) => sum + Object.keys(path).length, 0);
ok('endpoints in Swagger', String(endpoints));

compose('stop', 'redis');
try {
  const health = await waitFor('the server to notice', async () => {
    const body = await (await fetch(`${url}/api/health`)).json();
    return body.redis === 'down' && body;
  });
  const from = Date.now();
  const names = await inARow(10);
  const each = (Date.now() - from) / 10;
  assert.ok(each < 500, `${each} ms for one request`);
  ok('Redis stopped', `health says redis ${health.redis}, ${each.toFixed(0)} ms for one request, ${JSON.stringify(names)}`);
} finally {
  compose('start', 'redis');
}
await waitFor('Redis to come back', async () => (await (await fetch(`${url}/api/health`)).json()).redis === 'up', 60_000);
ok('Redis started again', 'health says redis up');
console.log('PASSED');
