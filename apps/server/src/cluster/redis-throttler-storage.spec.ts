import { RedisThrottlerStorage } from './redis-throttler-storage';
import type { RedisService } from './redis.service';

const redisWith = (command: unknown, ready = command !== null) => ({ command, ready }) as unknown as RedisService;

describe('RedisThrottlerStorage (rate limits shared by the copies of the server)', () => {
  it('counts in memory when there is no Redis, and blocks after the limit', async () => {
    const storage = new RedisThrottlerStorage(redisWith(null));
    const counts = [];
    for (let i = 0; i < 3; i++) counts.push(await storage.increment('ip-1', 60_000, 2, 60_000, 'default'));
    expect(counts.map((c) => c.totalHits)).toEqual([1, 2, 3]);
    expect(counts.map((c) => c.isBlocked)).toEqual([false, false, true]);
  });

  it('reads the answer of the Redis script: hits, seconds left in the window and of the block', async () => {
    const evalCalls: unknown[][] = [];
    const storage = new RedisThrottlerStorage(
      redisWith({
        eval: async (...args: unknown[]) => {
          evalCalls.push(args);
          return [21, 42_100, 60_000];
        },
      }),
    );
    await expect(storage.increment('user-7', 60_000, 20, 60_000, 'default')).resolves.toEqual({
      totalHits: 21,
      timeToExpire: 43,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
    // One key for the hits and one for the block, the same names on every copy.
    expect(evalCalls[0].slice(1, 4)).toEqual([2, 'ownstream:throttle:default:user-7:hits', 'ownstream:throttle:default:user-7:block']);
  });

  it('does not wait for Redis while it is not connected', async () => {
    const storage = new RedisThrottlerStorage(redisWith({ eval: () => new Promise(() => undefined) }, false));
    await expect(storage.increment('ip-1', 60_000, 5, 60_000, 'default')).resolves.toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('keeps working on its own when Redis does not answer', async () => {
    const storage = new RedisThrottlerStorage(redisWith({ eval: () => Promise.reject(new Error('Connection is closed')) }));
    await expect(storage.increment('ip-1', 60_000, 5, 60_000, 'default')).resolves.toMatchObject({ totalHits: 1, isBlocked: false });
  });
});
