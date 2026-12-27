import { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { SupabaseJwtVerifier } from '../auth/supabase-jwt.service';
import type { RedisService } from '../cluster/redis.service';
import type { RevocationList } from '../cluster/revocation-list.service';
import { EnvironmentVariables } from '../config/env.validation';
import { IceServersService } from '../sessions/ice-servers';
import { HealthController } from './health.controller';

const RELAY = { urls: 'turn:relay.example.com', username: 'short', credential: 'lived' };

describe('HealthController: the relay for game streams', () => {
  let request: jest.SpyInstance;
  let ice: IceServersService;
  let health: HealthController;
  const relay = async () => (await health.check()).relay;

  beforeEach(() => {
    jest.useFakeTimers();
    request = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, status: 201, json: async () => ({ iceServers: [RELAY] }) }) as Response);
    ice = new IceServersService({
      get: (name: string) => ({ TURN_KEY_ID: 'id', TURN_KEY_API_TOKEN: 'token' })[name],
    } as unknown as ConfigService<EnvironmentVariables, true>);
    health = new HealthController(
      { query: async () => [] } as unknown as DataSource,
      { ping: async () => null, nodeId: 'test' } as unknown as RedisService,
      { size: 0, stats: { checks: 0, answeredByFilter: 0, falsePositives: 0 } } as unknown as RevocationList,
      { stats: { local: 0, fallback: 0 } } as unknown as SupabaseJwtVerifier,
      ice,
    );
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('stays ready when nobody plays for days', async () => {
    await ice.get();
    for (let hour = 0; hour < 100; hour++) {
      await jest.advanceTimersByTimeAsync(3_600_000);
      expect(await relay()).toBe('ready');
    }
    expect(request.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('recovers by itself after Cloudflare failed when the server started', async () => {
    request.mockRejectedValueOnce(new TypeError('fetch failed'));
    await ice.get();
    expect(await relay()).toBe('down');
    await jest.advanceTimersByTimeAsync(61_000);
    await relay();
    await jest.advanceTimersByTimeAsync(0);
    expect(await relay()).toBe('ready');
  });

  it('does not wait for Cloudflare', async () => {
    request.mockImplementation(() => new Promise(() => undefined));
    await expect(relay()).resolves.toBe('down');
  });
});
