import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from './redis.service';

/**
 * Counts one request in a fixed window and blocks the caller when the limit is passed. It runs inside Redis
 * as one step, so two copies of the server that count the same caller at the same moment cannot both let a
 * request through that is over the limit.
 *
 * KEYS[1] the hits of the window, KEYS[2] the block. ARGV: window in ms, limit, block in ms.
 * Answers {hits, ms left in the window, ms left of the block}.
 */
const COUNT = `
local blocked = redis.call('PTTL', KEYS[2])
if blocked > 0 then
  return {tonumber(ARGV[2]) + 1, math.max(redis.call('PTTL', KEYS[1]), 0), blocked}
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local left = redis.call('PTTL', KEYS[1])
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  return {hits, left, tonumber(ARGV[3])}
end
return {hits, left, 0}
`;

/**
 * Where the rate limits (@Throttle) keep their counts. Behind the load balancer a caller's requests are
 * spread over the copies of the server, so the counts are kept in Redis: a limit of 20 a minute is then 20 for
 * the whole service, not 20 for each copy. Without Redis, or while Redis does not answer, the counts stay in
 * this copy's memory, as the default storage of Nest does.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger('RateLimits');
  private readonly memory = new ThrottlerStorageService();
  private warned = false;

  constructor(private readonly redis: RedisService) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    const command = this.redis.command;
    // Not connected (Redis restarts, or the network to it is down): count here at once instead of waiting.
    if (!command || !this.redis.ready) return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    const base = `ownstream:throttle:${throttlerName}:${key}`;
    try {
      const [hits, left, block] = (await command.eval(COUNT, 2, `${base}:hits`, `${base}:block`, ttl, limit, blockDuration)) as number[];
      this.warned = false;
      return {
        totalHits: hits,
        timeToExpire: Math.ceil(left / 1000),
        isBlocked: block > 0,
        timeToBlockExpire: Math.ceil(block / 1000),
      };
    } catch (err) {
      if (!this.warned) this.logger.warn(`Redis did not answer, rate limits are counted by this copy alone: ${(err as Error).message}`);
      this.warned = true;
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }
}
