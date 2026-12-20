import type { Namespace, Socket } from 'socket.io';
import { HostRegistry, hostRoom } from '../realtime/host-registry.service';
import { RelayService } from '../realtime/relay.service';
import { clusterNode, delivered, FakeRedisServer } from './fake-redis.testing';

/** What the registry needs of Socket.IO: rooms that the Redis adapter would carry to the other copy. */
function fakeNamespace() {
  const sent: { room: string; event: string; payload: unknown }[] = [];
  const closed: string[] = [];
  const namespace = {
    sockets: new Map<string, Socket>(),
    to: (room: string) => ({ emit: (event: string, payload: unknown) => sent.push({ room, event, payload }) }),
    in: (room: string) => ({ disconnectSockets: () => closed.push(room) }),
  };
  return { namespace: namespace as unknown as Namespace, sent, closed };
}

const hostSocket = (id: string) => ({ id, emit: jest.fn(), join: jest.fn(), disconnect: jest.fn() }) as unknown as Socket & { emit: jest.Mock };

/** Two copies of the server behind the load balancer, on one Redis. */
async function twoCopies() {
  const redis = new FakeRedisServer();
  const nodes = await Promise.all(['server-a', 'server-b'].map(async (name) => {
    const node = await clusterNode(name, redis);
    const registry = new HostRegistry(node.bus, node.redis);
    await registry.onModuleInit();
    const io = fakeNamespace();
    registry.attach(io.namespace);
    const relay = new RelayService(node.bus);
    relay.onModuleInit();
    return { ...node, registry, relay, io };
  }));
  return { redis, a: nodes[0], b: nodes[1], stop: () => Promise.all(nodes.map((n) => n.stop())) };
}

describe('several copies of the server on one Redis', () => {
  it('know which PC is connected, also when its socket is on the other copy', async () => {
    const { a, b, stop } = await twoCopies();
    const socket = hostSocket('sock-1');
    a.registry.register({ deviceId: 'pc-1', userId: 'user-1', mode: 'ai', socket });
    await delivered();

    expect(b.registry.get('pc-1')).toEqual({ deviceId: 'pc-1', userId: 'user-1', socketId: 'sock-1', mode: 'ai', node: 'server-a' });
    expect(b.registry.onlineFor('user-1')).toHaveLength(1);
    expect(socket.join).toHaveBeenCalledWith(hostRoom('pc-1'));

    // Copy B sends to the room of the PC; the Redis adapter delivers it on copy A.
    expect(b.registry.emitToHost('pc-1', 'mode:set', { mode: 'streaming' })).toBe(true);
    expect(b.io.sent).toEqual([{ room: 'host:pc-1', event: 'mode:set', payload: { mode: 'streaming' } }]);
    // Copy A holds the socket and sends straight to it.
    a.registry.emitToHost('pc-1', 'mode:set', { mode: 'ai' });
    expect(socket.emit).toHaveBeenCalledWith('mode:set', { mode: 'ai' });

    a.registry.setMode('pc-1', 'streaming');
    await delivered();
    expect(b.registry.get('pc-1')?.mode).toBe('streaming');

    a.registry.unregister('pc-1', 'sock-1');
    await delivered();
    expect(b.registry.get('pc-1')).toBeUndefined();
    expect(b.registry.emitToHost('pc-1', 'mode:set', {})).toBe(false);
    await stop();
  });

  it('closes the socket of a PC on the copy that holds it', async () => {
    const { a, b, stop } = await twoCopies();
    a.registry.register({ deviceId: 'pc-1', userId: 'user-1', mode: 'ai', socket: hostSocket('sock-1') });
    await delivered();
    b.registry.disconnect(b.registry.get('pc-1')!);
    expect(b.io.closed).toEqual(['sock-1']);
    await stop();
  });

  it('lets a copy that starts later learn the PCs of the others from Redis', async () => {
    const { redis, a, stop } = await twoCopies();
    a.registry.register({ deviceId: 'pc-1', userId: 'user-1', mode: 'ai', socket: hostSocket('sock-1') });
    const late = await clusterNode('server-c', redis);
    expect(await late.bus.othersAlive()).toBe(true);
    const registry = new HostRegistry(late.bus, late.redis);
    await registry.onModuleInit();
    expect(registry.get('pc-1')).toMatchObject({ node: 'server-a', socketId: 'sock-1' });
    await Promise.all([stop(), late.stop()]);
  });

  it('starts a new cluster empty, and a single copy without Redis knows only itself', async () => {
    const redis = new FakeRedisServer();
    redis.hashes.set('ownstream:hosts', new Map([['pc-old', JSON.stringify({ deviceId: 'pc-old', userId: 'u', socketId: 's', mode: 'ai', node: 'gone' })]]));
    const first = await clusterNode('server-a', redis);
    expect(await first.bus.othersAlive()).toBe(false);
    const registry = new HostRegistry(first.bus, first.redis);
    await registry.onModuleInit();
    expect(registry.get('pc-old')).toBeUndefined();

    const alone = await clusterNode('alone');
    expect(alone.redis.enabled).toBe(false);
    expect(await alone.bus.othersAlive()).toBe(false);
    await Promise.all([first.stop(), alone.stop()]);
  });

  it('share the encrypted chat channels, so the answer of the PC finds the browser on the other copy', async () => {
    const { a, b, stop } = await twoCopies();
    // The browser is on copy A, the PC on copy B.
    const channel = a.relay.open('user-1', 'pc-1', 'host-sock', 'viewer-sock')!;
    await delivered();
    expect(b.relay.route(channel.channelId, 'host-sock', 'toViewer')).toMatchObject({ to: 'viewer-sock' });
    expect(b.relay.route(channel.channelId, 'someone-else', 'toViewer')).toBeNull();
    a.relay.dropForSocket('viewer-sock');
    await delivered();
    expect(b.relay.route(channel.channelId, 'host-sock', 'toViewer')).toBeNull();
    await stop();
  });

  it('refuse a revoked token on every copy, and remember it for a copy that starts later', async () => {
    const { redis, a, b, stop } = await twoCopies();
    const issued = Date.now() - 1_000;
    expect(b.revocations.isRevoked('pc-1', issued)).toBe(false);
    a.revocations.revoke('pc-1', 60_000);
    await delivered();
    expect(b.revocations.isRevoked('pc-1', issued)).toBe(true);
    const late = await clusterNode('server-c', redis);
    expect(late.revocations.isRevoked('pc-1', issued)).toBe(true);
    // Tokens issued after the revocation are fine, and the Bloom filter answered most questions alone.
    expect(late.revocations.isRevoked('pc-1', Date.now() + 1_000)).toBe(false);
    expect(late.revocations.isRevoked('pc-2', issued)).toBe(false);
    expect(late.revocations.stats.answeredByFilter).toBe(1);
    await Promise.all([stop(), late.stop()]);
  });

  it('forgets a revocation once no such token can still be valid', async () => {
    const { a, stop } = await twoCopies();
    const now = Date.now();
    a.revocations.revoke('pc-1', 1_000, now);
    expect(a.revocations.isRevoked('pc-1', now - 10, now + 500)).toBe(true);
    expect(a.revocations.isRevoked('pc-1', now - 10, now + 2_000)).toBe(false);
    await stop();
  });
});
