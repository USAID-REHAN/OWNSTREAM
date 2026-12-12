import type { StoredChatMessage } from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { startHost, TestHost, until } from './helpers/host';

const exchange = (): [StoredChatMessage, StoredChatMessage] => [
  { id: randomUUID(), role: 'user', text: 'q', at: new Date().toISOString() },
  { id: randomUUID(), role: 'assistant', text: 'a', at: new Date().toISOString(), model: 'm' },
];

describe('connection to the server', () => {
  let host: TestHost;
  afterEach(() => host.stop());

  it('signs in with its token and mode, then sends heartbeats the server accepts', async () => {
    host = await startHost();
    expect(host.server.sent('host:hello')).toEqual([{ token: host.server.token, mode: 'ai' }]);
    await until(() => host.server.sent('host:heartbeat').length >= 2, 'two heartbeats');
    expect(host.server.sent('host:heartbeat')[0]).toEqual({ cpu: 12.5, gpu: null, ram: 40, mode: 'ai' });
  });

  it('comes back after the server closes the connection', async () => {
    host = await startHost();
    host.server.host!.disconnect(true);
    await until(() => host.events.some((e) => e.event === 'disconnected'), 'the host to notice');
    await until(() => host.server.hellos === 2 && host.controller.state.server === 'connected', 'the second hello');
  });

  it('comes back after the server was away for a while', async () => {
    host = await startHost();
    const { port } = host.server;
    await host.server.stop();
    await until(() => host.controller.state.server !== 'connected', 'the host to notice');
    await new Promise((r) => setTimeout(r, 150));
    await host.server.listen(port);
    await until(() => host.controller.state.server === 'connected', 'the connection to return');
  });

  it('goes back to pairing only when the server does not know the token', async () => {
    host = await startHost();
    host.store.saveExchange(randomUUID(), ...exchange());
    host.server.paired = false;
    host.server.host!.disconnect(true);
    await until(() => host.controller.state.view === 'pairing', 'the pairing view');
    expect(host.controller.state.notice).toBe('This PC was unpaired');
    expect(host.vault.token).toBeNull();
    // The chats belonged to the account this PC just left.
    expect(host.store.keepOnlyConversations([])).toBe(0);
  });

  it.each(['Something went wrong', 'Invalid host:hello payload', 'Too many attempts', 'Unknown or unpaired device.'])(
    'keeps the token after the error "%s"',
    async (error) => {
      let refusals = 0;
      host = await startHost({
        connect: false,
        prepare: ({ server }) => (server.helloAnswer = () => (refusals++ < 3 ? { ok: false, error } : null)),
      });
      await until(() => host.controller.state.server === 'connected', 'the connection after three refusals');
      expect(host.vault.token).toBe(host.server.token);
      expect(host.controller.state.view).toBe('main');
    },
  );

  it('keeps the token when the server never answers the hello', async () => {
    host = await startHost({ connect: false, timings: { ackTimeoutMs: 50 }, prepare: ({ server }) => server.dropAcks.add('host:hello') });
    await until(() => host.server.hellos >= 2, 'a second try');
    expect(host.vault.token).toBe(host.server.token);
    host.server.dropAcks.clear();
    await until(() => host.controller.state.server === 'connected', 'the connection');
  });

  it('deletes the local messages of conversations that were deleted while it was away', async () => {
    const [kept, deleted] = [randomUUID(), randomUUID()];
    host = await startHost({
      prepare: ({ server, store }) => {
        store.saveExchange(kept, ...exchange());
        store.saveExchange(deleted, ...exchange());
        server.conversationIds = [kept];
      },
    });
    expect(host.store.messages(kept)).toHaveLength(2);
    expect(host.store.messages(deleted)).toHaveLength(0);
  });

  it('deletes nothing when the server sends no usable list', async () => {
    const conversation = randomUUID();
    host = await startHost({
      prepare: ({ server, store }) => {
        store.saveExchange(conversation, ...exchange());
        server.conversationIds = undefined;
      },
    });
    expect(host.store.messages(conversation)).toHaveLength(2);
  });

  it('unpairs from the window: the server removes the PC first, then the token goes', async () => {
    host = await startHost();
    expect(await host.controller.run({ cmd: 'unpair' })).toBeNull();
    expect(host.server.requests).toContain('DELETE /api/host/device');
    expect(host.vault.token).toBeNull();
    expect(host.controller.state).toMatchObject({ view: 'pairing', notice: 'This PC was unpaired' });
    await until(() => host.controller.state.pairing.status === 'waiting', 'a new code');
    expect(host.events.filter((e) => e.event === 'unpaired')).toHaveLength(1);
  });

  it('stays paired when the server cannot be reached for unpairing', async () => {
    host = await startHost();
    host.server.httpErrors.push({ path: 'DELETE /api/host/device', status: 503 });
    expect(await host.controller.run({ cmd: 'unpair' })).toMatch(/still paired/);
    expect(host.vault.token).toBe(host.server.token);
    expect(host.controller.state.view).toBe('main');
  });
});
