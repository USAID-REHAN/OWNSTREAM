import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RedisService } from './redis.service';

/** The Redis channel all copies of the server listen on. */
export const BUS_CHANNEL = 'ownstream:bus';
/** Each copy says it is alive this often, and counts as gone after twice as long. */
export const NODE_BEAT_MS = 10_000;
const NODE_KEY = (id: string) => `ownstream:node:${id}`;

type Handler = (data: unknown) => void;

/**
 * Messages between the copies of the server. A message is handled at once by the copy that sends it, and by
 * every other copy when Redis delivers it. Without Redis there is only this copy, so only the first part runs.
 *
 * Used to keep small tables the same on every copy (connected PCs, chat channels, stream pairs, revoked
 * tokens), so a request can be answered by whichever copy the load balancer chose.
 */
@Injectable()
export class ClusterBus implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('ClusterBus');
  private readonly handlers = new Map<string, Handler[]>();
  private beat: NodeJS.Timeout | null = null;

  constructor(private readonly redis: RedisService) {}

  get nodeId(): string {
    return this.redis.nodeId;
  }

  async onModuleInit(): Promise<void> {
    const { sub, command } = this.redis;
    if (!sub || !command) return;
    sub.on('message', (channel: string, raw: string) => {
      if (channel === BUS_CHANNEL) this.receive(raw);
    });
    await sub.subscribe(BUS_CHANNEL);
    const alive = () => command.set(NODE_KEY(this.nodeId), String(Date.now()), 'PX', NODE_BEAT_MS * 2).catch(() => undefined);
    await alive();
    this.beat = setInterval(() => void alive(), NODE_BEAT_MS);
    this.beat.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.beat) clearInterval(this.beat);
    await this.redis.command?.del(NODE_KEY(this.nodeId)).catch(() => undefined);
  }

  on(topic: string, handler: Handler): void {
    this.handlers.set(topic, [...(this.handlers.get(topic) ?? []), handler]);
  }

  /** Handles the message here at once, then sends it to the other copies. */
  publish(topic: string, data: unknown): void {
    this.deliver(topic, data);
    this.redis.pub?.publish(BUS_CHANNEL, JSON.stringify({ from: this.nodeId, topic, data })).catch((err: Error) => this.logger.warn(`Could not publish ${topic}: ${err.message}`));
  }

  /**
   * True when another copy of the server is running. A copy that starts must then not reset what the
   * others are still doing, such as marking every PC offline.
   */
  async othersAlive(): Promise<boolean> {
    const { command } = this.redis;
    if (!command) return false;
    try {
      const keys = await command.keys(NODE_KEY('*'));
      return keys.some((key) => key !== NODE_KEY(this.nodeId));
    } catch {
      return false;
    }
  }

  private receive(raw: string): void {
    let message: { from?: unknown; topic?: unknown; data?: unknown };
    try {
      message = JSON.parse(raw) as typeof message;
    } catch {
      return;
    }
    if (message.from === this.nodeId || typeof message.topic !== 'string') return;
    this.deliver(message.topic, message.data);
  }

  private deliver(topic: string, data: unknown): void {
    for (const handler of this.handlers.get(topic) ?? []) {
      try {
        handler(data);
      } catch (err) {
        this.logger.warn(`${topic}: ${(err as Error).message}`);
      }
    }
  }
}
