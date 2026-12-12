import { afterEach, describe, expect, it } from 'vitest';
import { ServerApi } from '../src/core/server-api';
import { MemoryVault } from '../src/test-vaults';
import { FakeServer } from './helpers/fake-server';
import { startHost, TestHost, until } from './helpers/host';

describe('pairing', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const pairing = () => host.controller.state.pairing;

  it('shows a code, waits for the website, saves the token and connects', async () => {
    host = await startHost({ paired: false });
    await until(() => pairing().status === 'waiting', 'a code');
    expect(host.controller.state.view).toBe('pairing');
    expect(pairing().code).toMatch(/^\d{6}$/);
    expect(Date.parse(pairing().expiresAt!) - Date.now()).toBeGreaterThan(290_000);

    host.server.claimCode(pairing().code!);
    await until(() => host.controller.state.server === 'connected', 'the first connection');
    expect(host.vault.token).toBe(host.server.token);
    expect(host.controller.state).toMatchObject({ view: 'main', notice: null });
    await until(() => host.controller.state.device.ownerName === 'Usaid', 'the name of the owner');
    expect(host.controller.state.device.name).toBe('Gaming laptop at home');
    // The token is in no event and not in the state the window gets.
    expect(JSON.stringify([host.events, host.controller.state])).not.toContain(host.server.token);
  });

  it('gets a new code when one expires, and stops after three that nobody used', async () => {
    host = await startHost({ paired: false, prepare: ({ server }) => (server.codeLifetimeMs = 60) });
    await until(() => pairing().status === 'stopped', 'the third code to expire');
    expect(host.server.pairingCodes).toHaveLength(3);
    expect(host.events.filter((e) => e.event === 'pairing')).toHaveLength(3);

    host.server.codeLifetimeMs = 300_000;
    await host.controller.run({ cmd: 'new_code' });
    await until(() => pairing().status === 'waiting', 'a new code after the button');
    expect(host.server.pairingCodes).toHaveLength(4);
  });

  it('waits and explains when the server says 429, then goes on', async () => {
    host = await startHost({
      paired: false,
      prepare: ({ server }) => server.httpErrors.push({ path: '/api/host/pairing-code', status: 429, headers: { 'Retry-After': '1' } }),
    });
    await until(() => pairing().problem !== null, 'the message about too many tries');
    expect(pairing().problem).toMatch(/Too many tries/);
    const before = Date.now();
    await until(() => pairing().status === 'waiting', 'the code after the wait');
    expect(Date.now() - before).toBeGreaterThan(700);
    expect(pairing().problem).toBeNull();
  });

  it('keeps the same code through a failed status request', async () => {
    host = await startHost({ paired: false, prepare: ({ server }) => server.httpErrors.push({ path: '/api/host/pairing-status', status: 500 }) });
    await until(() => host.events.some((e) => e.event === 'problem'), 'the message about the server problem');
    const { code } = pairing();
    await until(() => pairing().problem === null, 'the next good answer');
    host.server.claimCode(code!);
    await until(() => host.controller.state.server === 'connected', 'the connection');
    expect(host.server.pairingCodes).toHaveLength(1);
  });

  it('gets a new code when the server does not know the old one any more (404 or 410)', async () => {
    host = await startHost({ paired: false, prepare: ({ server }) => server.httpErrors.push({ path: '/api/host/pairing-status', status: 410 }) });
    await until(() => host.server.pairingCodes.length === 2, 'a second code');
  });

  it('does not ask for a code when the token could not be kept safely', async () => {
    const vault = new MemoryVault();
    vault.available = false;
    host = await startHost({ paired: false, vault });
    await new Promise((r) => setTimeout(r, 60));
    expect(host.server.pairingCodes).toHaveLength(0);
    expect(host.controller.state.notice).toMatch(/cannot encrypt/);
  });

  it('says why it has to be paired again when the saved token cannot be read', async () => {
    const vault = new MemoryVault();
    vault.load = async () => Promise.reject(new Error('wrong key'));
    host = await startHost({ paired: false, vault });
    expect(host.controller.state).toMatchObject({ view: 'pairing', notice: expect.stringMatching(/could not be read/) });
    await until(() => pairing().status === 'waiting', 'a code');
  });

  it('removes the new device from the account again when saving the token fails', async () => {
    const vault = new MemoryVault();
    vault.save = async () => Promise.reject(new Error('disk full'));
    host = await startHost({ paired: false, vault });
    await until(() => pairing().status === 'waiting', 'a code');
    host.server.claimCode(pairing().code!);
    await until(() => host.server.requests.includes('DELETE /api/host/device'), 'the device to be removed');
    await until(() => host.controller.state.notice !== null, 'the message');
    expect(host.controller.state.view).toBe('pairing');
  });
});

describe('server requests', () => {
  it('say when the server takes long, and when it is over', async () => {
    const server = await FakeServer.start();
    server.httpDelayMs = 80;
    const slow: boolean[] = [];
    const api = new ServerApi(server.url, { slowAfterMs: 20, onSlow: (s) => slow.push(s) });
    await api.createPairingCode('PC', 'Windows 11');
    await until(() => slow.length === 2, 'both messages');
    expect(slow).toEqual([true, false]);
    await server.stop();
    await expect(api.device('x')).rejects.toMatchObject({ status: null });
  });

  it('measure the life of a code with the clock of the server', async () => {
    const server = await FakeServer.start();
    server.codeLifetimeMs = 300_000;
    const code = await new ServerApi(server.url).createPairingCode('PC'.repeat(60), 'Windows 11');
    expect(code.validForMs).toBeGreaterThan(297_000);
    expect(code.validForMs).toBeLessThan(302_000);
    await server.stop();
  });
});
