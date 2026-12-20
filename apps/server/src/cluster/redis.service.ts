import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import type { EnvironmentVariables } from '../config/env.validation';

/**
 * The connection to Redis, when REDIS_URL is set. Several copies of the server behind a load balancer share
 * their state through it: which PC is connected to which copy, open chat channels, revoked tokens, and the
 * Socket.IO rooms (through the Redis adapter).
 *
 * Without REDIS_URL the server runs as one copy and keeps that state in memory, as before. Tests and the free
 * Render plan work that way.
 *
 * Three connections, because a connection that subscribes to channels can do nothing else:
 *  - command: GET, SET, HSET, ZADD and the like
 *  - pub / sub: publish and subscribe, shared with the Socket.IO adapter so that every message between the
 *    copies goes through one connection and keeps its order.
 */
/** The longest a command may wait for Redis. */
const COMMAND_TIMEOUT_MS = 2_000;

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger('Redis');
  /** Names this copy of the server in logs, in the X-Served-By header and in /api/health. */
  readonly nodeId: string;
  readonly command: Redis | null;
  readonly pub: Redis | null;
  readonly sub: Redis | null;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.nodeId = config.get('INSTANCE_ID', { infer: true }) || `${hostname()}-${process.pid}-${randomBytes(2).toString('hex')}`;
    const url = config.get('REDIS_URL', { infer: true });
    if (!url) {
      this.command = this.pub = this.sub = null;
      return;
    }
    // While Redis is away, ioredis keeps commands in a queue until it is back. A command that waits longer than
    // COMMAND_TIMEOUT_MS fails instead, so no request of a user waits for Redis; the callers then go on alone.
    const options = {
      maxRetriesPerRequest: 3,
      enableAutoPipelining: true,
      connectTimeout: 2_000,
      commandTimeout: COMMAND_TIMEOUT_MS,
      connectionName: `ownstream-${this.nodeId}`,
    };
    this.command = new Redis(url, options);
    this.pub = new Redis(url, options);
    // The subscriber waits for messages without end, so it has no time limit.
    this.sub = new Redis(url, { ...options, commandTimeout: undefined, maxRetriesPerRequest: null });
    for (const [name, client] of [['command', this.command], ['pub', this.pub], ['sub', this.sub]] as const) {
      client.on('error', (err: Error) => this.logger.warn(`${name}: ${err.message}`));
    }
    this.logger.log(`Shared state in Redis, this copy is ${this.nodeId}`);
  }

  get enabled(): boolean {
    return this.command !== null;
  }

  /** Connected right now. While it is not, the rate limits and the health check do not wait for Redis. */
  get ready(): boolean {
    return this.command?.status === 'ready';
  }

  /** For /api/health: true when Redis answers, null when it is not used. */
  async ping(): Promise<boolean | null> {
    if (!this.command) return null;
    if (!this.ready) return false;
    try {
      return (await this.command.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.command, this.pub, this.sub].map((client) => client?.quit().catch(() => undefined)));
  }
}
