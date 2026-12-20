import { EventEmitter } from 'node:events';
import type { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { ClusterBus } from './cluster-bus.service';
import { RedisService } from './redis.service';
import { RevocationList } from './revocation-list.service';

/**
 * Tests only: the few Redis commands Ownstream uses, in memory. Several FakeRedis connections on one
 * FakeRedisServer see the same data and the same channels, like several copies of the server on one Redis.
 */
export class FakeRedisServer {
  readonly strings = new Map<string, string>();
  readonly hashes = new Map<string, Map<string, string>>();
  readonly sorted = new Map<string, { score: number; member: string }[]>();
  readonly subscribers = new Set<FakeRedis>();
  readonly published: { channel: string; message: string }[] = [];

  connect(): FakeRedis {
    return new FakeRedis(this);
  }
}

export class FakeRedis extends EventEmitter {
  private readonly channels = new Set<string>();
  /** As in ioredis: 'ready' while connected. */
  status = 'ready';

  constructor(private readonly server: FakeRedisServer) {
    super();
  }

  async ping(): Promise<string> {
    return 'PONG';
  }
  async quit(): Promise<string> {
    this.server.subscribers.delete(this);
    return 'OK';
  }
  async subscribe(...channels: string[]): Promise<number> {
    channels.forEach((channel) => this.channels.add(channel));
    this.server.subscribers.add(this);
    return this.channels.size;
  }
  async publish(channel: string, message: string): Promise<number> {
    this.server.published.push({ channel, message });
    let count = 0;
    for (const subscriber of this.server.subscribers) {
      if (!subscriber.channels.has(channel)) continue;
      count += 1;
      // Redis delivers later, never inside the publish call.
      setImmediate(() => subscriber.emit('message', channel, message));
    }
    return count;
  }
  async set(key: string, value: string): Promise<string> {
    this.server.strings.set(key, value);
    return 'OK';
  }
  async keys(pattern: string): Promise<string[]> {
    const prefix = pattern.replace(/\*$/, '');
    return [...this.server.strings.keys(), ...this.server.hashes.keys(), ...this.server.sorted.keys()].filter((key) => key.startsWith(prefix));
  }
  async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const key of keys) count += Number(this.server.strings.delete(key) || this.server.hashes.delete(key) || this.server.sorted.delete(key));
    return count;
  }
  async hset(key: string, field: string, value: string): Promise<number> {
    const hash = this.server.hashes.get(key) ?? new Map<string, string>();
    this.server.hashes.set(key, hash);
    hash.set(field, value);
    return 1;
  }
  async hget(key: string, field: string): Promise<string | null> {
    return this.server.hashes.get(key)?.get(field) ?? null;
  }
  async hdel(key: string, field: string): Promise<number> {
    return Number(this.server.hashes.get(key)?.delete(field) ?? false);
  }
  async hgetall(key: string): Promise<Record<string, string>> {
    return Object.fromEntries(this.server.hashes.get(key) ?? []);
  }
  async zadd(key: string, score: number, member: string): Promise<number> {
    const set = (this.server.sorted.get(key) ?? []).filter((entry) => entry.member !== member);
    set.push({ score, member });
    this.server.sorted.set(key, set);
    return 1;
  }
  async zremrangebyscore(key: string, _min: string, max: number): Promise<number> {
    const set = this.server.sorted.get(key) ?? [];
    const kept = set.filter((entry) => entry.score > max);
    this.server.sorted.set(key, kept);
    return set.length - kept.length;
  }
  async zrangebyscore(key: string, min: number): Promise<string[]> {
    return (this.server.sorted.get(key) ?? []).filter((entry) => entry.score >= min).map((entry) => entry.member);
  }
}

export function configWith(values: Record<string, string | undefined>): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

/** One copy of the server: on a FakeRedisServer, or alone without Redis when none is given. */
export async function clusterNode(nodeId: string, server?: FakeRedisServer) {
  const redis = new RedisService(configWith({ INSTANCE_ID: nodeId }) as never);
  if (server) {
    Object.assign(redis, { command: server.connect() as unknown as Redis, pub: server.connect() as unknown as Redis, sub: server.connect() as unknown as Redis });
  }
  const bus = new ClusterBus(redis);
  await bus.onModuleInit();
  const revocations = new RevocationList(redis, bus);
  await revocations.onModuleInit();
  return { redis, bus, revocations, stop: () => Promise.all([bus.onModuleDestroy(), revocations.onModuleDestroy()]) };
}

/** Waits until Redis has delivered everything that was published. */
export const delivered = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
