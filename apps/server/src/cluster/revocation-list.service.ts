import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BloomFilter } from './bloom-filter';
import { ClusterBus } from './cluster-bus.service';
import { RedisService } from './redis.service';

const REDIS_KEY = 'ownstream:revoked';
const TOPIC = 'revoked';
/** Sized for this many revocations at a time, with one false "maybe" in a thousand. */
export const BLOOM_CAPACITY = 10_000;
export const BLOOM_FALSE_POSITIVE_RATE = 0.001;
/** Expired entries leave the filter when it is built again. */
const REBUILD_MS = 5 * 60_000;

interface Revoked {
  id: string;
  /** Tokens issued before this moment are refused (milliseconds). */
  at: number;
  /** After this moment no such token can still be valid, so the entry can go. */
  until: number;
}

/**
 * A signed token (JWT) stays valid until it expires, even when the PC is unpaired or the account is deleted
 * a minute after it was issued. This list closes that gap: it holds the ids (a device or a user) whose
 * tokens must be refused, and each entry lives only as long as such a token could.
 *
 * Every request asks isRevoked(). The Bloom filter answers "certainly not" for nearly all of them from
 * memory; only a "maybe" is checked in the exact table. With Redis, the table is also saved in a sorted set
 * (score = end of life), so a copy of the server that starts later knows it too, and new entries reach every
 * copy through the cluster bus.
 */
@Injectable()
export class RevocationList implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('RevocationList');
  private readonly entries = new Map<string, Revoked>();
  private filter = BloomFilter.forCapacity(BLOOM_CAPACITY, BLOOM_FALSE_POSITIVE_RATE);
  private timer: NodeJS.Timeout | null = null;
  /** How often the filter said "certainly not", for /api/health. */
  readonly stats = { checks: 0, answeredByFilter: 0, falsePositives: 0 };

  constructor(
    private readonly redis: RedisService,
    private readonly bus: ClusterBus,
  ) {}

  async onModuleInit(): Promise<void> {
    this.bus.on(TOPIC, (data) => {
      const entry = readEntry(data);
      if (entry) this.remember(entry);
    });
    this.timer = setInterval(() => this.rebuild(), REBUILD_MS);
    this.timer.unref();
    const { command } = this.redis;
    if (!command) return;
    try {
      const now = Date.now();
      await command.zremrangebyscore(REDIS_KEY, '-inf', now);
      const saved = await command.zrangebyscore(REDIS_KEY, now, '+inf');
      for (const raw of saved) {
        const entry = readEntry(safeJson(raw));
        if (entry) this.remember(entry);
      }
    } catch (err) {
      this.logger.warn(`Could not load the revoked tokens: ${(err as Error).message}`);
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Refuses every token of this id that was issued until now and is valid for at most lifetimeMs. */
  revoke(id: string, lifetimeMs: number, now = Date.now()): void {
    const entry: Revoked = { id, at: now, until: now + lifetimeMs };
    this.bus.publish(TOPIC, entry);
    this.redis.command?.zadd(REDIS_KEY, entry.until, JSON.stringify(entry)).catch((err: Error) => this.logger.warn(`Could not save a revoked token: ${err.message}`));
  }

  /** True when a token of this id, issued at issuedAtMs, must be refused. */
  isRevoked(id: string, issuedAtMs: number, now = Date.now()): boolean {
    this.stats.checks += 1;
    if (!this.filter.mightContain(id)) {
      this.stats.answeredByFilter += 1;
      return false;
    }
    const entry = this.entries.get(id);
    const revoked = entry !== undefined && entry.until > now && issuedAtMs <= entry.at;
    if (!entry || entry.until <= now) this.stats.falsePositives += 1;
    return revoked;
  }

  get size(): number {
    return this.entries.size;
  }

  private remember(entry: Revoked): void {
    const known = this.entries.get(entry.id);
    // A later revocation covers more tokens.
    if (known && known.at >= entry.at && known.until >= entry.until) return;
    this.entries.set(entry.id, { at: Math.max(entry.at, known?.at ?? 0), until: Math.max(entry.until, known?.until ?? 0), id: entry.id });
    this.filter.add(entry.id);
  }

  /** A Bloom filter cannot forget, so it is built again from the entries that are still alive. */
  private rebuild(now = Date.now()): void {
    for (const [id, entry] of this.entries) if (entry.until <= now) this.entries.delete(id);
    const filter = BloomFilter.forCapacity(BLOOM_CAPACITY, BLOOM_FALSE_POSITIVE_RATE);
    for (const id of this.entries.keys()) filter.add(id);
    this.filter = filter;
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readEntry(value: unknown): Revoked | null {
  const { id, at, until } = (value ?? {}) as Record<string, unknown>;
  return typeof id === 'string' && id.length <= 100 && typeof at === 'number' && typeof until === 'number' ? { id, at, until } : null;
}
