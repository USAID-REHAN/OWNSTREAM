import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';
import { iceServersFrom, IceServersService } from './ice-servers';

const HOUR = 3_600_000;
const STUN = { urls: ['stun:stun.example.com:3478'] };
const RELAY = { urls: ['turn:relay.example.com:3478?transport=udp', 'turns:relay.example.com:443?transport=tcp'], username: 'short', credential: 'lived' };
const OWN = { STUN_URLS: 'stun:own.example.com', TURN_URL: 'turn:own.example.com', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'c' };
const OWN_LIST = [{ urls: ['stun:own.example.com'] }, { urls: ['turn:own.example.com'], username: 'u', credential: 'c' }];
const KEY = { TURN_KEY_ID: 'key-id', TURN_KEY_API_TOKEN: 'k1-secret' };

const serviceWith = (settings: Record<string, string>) =>
  new IceServersService({ get: (name: string) => settings[name] } as unknown as ConfigService<EnvironmentVariables, true>);
const answer = (body: unknown, status = 201) => ({ ok: status < 300, status, json: async () => body }) as Response;

describe('iceServersFrom', () => {
  it('builds the list from the settings', () => {
    expect(iceServersFrom({})).toEqual([]);
    expect(iceServersFrom({ STUN_URLS: 'stun:a, stun:b', TURN_URL: 'turn:t', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'c' })).toEqual([
      { urls: ['stun:a', 'stun:b'] },
      { urls: ['turn:t'], username: 'u', credential: 'c' },
    ]);
  });

  it('takes several addresses of one relay, so a network that blocks UDP can use TCP or TLS', () => {
    const [relay] = iceServersFrom({ TURN_URL: 'turn:t:3478, turns:t:443?transport=tcp,', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'c' });
    expect(relay.urls).toEqual(['turn:t:3478', 'turns:t:443?transport=tcp']);
  });
});

describe('IceServersService', () => {
  let request: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    request = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => answer({ iceServers: [STUN, RELAY] }));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('uses only the settings when there is no Cloudflare key, or half of one', async () => {
    await expect(serviceWith(OWN).get()).resolves.toEqual(OWN_LIST);
    await expect(serviceWith({ ...OWN, TURN_KEY_ID: 'key-id' }).get()).resolves.toEqual(OWN_LIST);
    expect(request).not.toHaveBeenCalled();
  });

  it('gets a short-lived password for the relay with the key', async () => {
    await expect(serviceWith({ ...OWN, ...KEY }).get()).resolves.toEqual([STUN, RELAY]);
    expect(request).toHaveBeenCalledWith(
      'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers',
      expect.objectContaining({
        method: 'POST',
        headers: { authorization: 'Bearer k1-secret', 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: 172_800 }),
      }),
    );
  });

  it('asks once for many sessions, and again before the password could run out during a game', async () => {
    const service = serviceWith(KEY);
    await Promise.all([service.get(), service.get(), service.get()]);
    jest.advanceTimersByTime(23 * HOUR);
    await service.get();
    expect(request).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2 * HOUR);
    await service.get();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['refuses the key', async () => answer({}, 403)],
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed'))],
    ['answers with something else', async () => answer({ iceServers: [{ urls: 5 }] })],
    ['answers without a relay', async () => answer({ iceServers: [STUN] })],
  ])('still gives the servers of the settings when Cloudflare %s, and tries again after a minute', async (_, broken) => {
    request.mockImplementation(broken as () => Promise<Response>);
    const service = serviceWith({ ...OWN, ...KEY });
    await expect(service.get()).resolves.toEqual(OWN_LIST);
    await service.get();
    expect(request).toHaveBeenCalledTimes(1);

    request.mockImplementation(async () => answer({ iceServers: [STUN, RELAY] }));
    jest.advanceTimersByTime(61_000);
    await expect(service.get()).resolves.toEqual([STUN, RELAY]);
  });

  it('keeps a password that still works when Cloudflare is down at the time of the renewal', async () => {
    const service = serviceWith({ ...OWN, ...KEY });
    await service.get();
    request.mockRejectedValue(new TypeError('fetch failed'));
    jest.advanceTimersByTime(30 * HOUR);
    await expect(service.get()).resolves.toEqual([STUN, RELAY]);
    jest.advanceTimersByTime(19 * HOUR);
    await expect(service.get()).resolves.toEqual(OWN_LIST);
  });

  it('says for the health check whether a relay is ready', async () => {
    const none = serviceWith({ STUN_URLS: OWN.STUN_URLS });
    await none.get();
    expect(none.status).toBe('off');
    expect(serviceWith(OWN).status).toBe('ready');

    const cloudflare = serviceWith(KEY);
    expect(cloudflare.status).toBe('down');
    await cloudflare.get();
    expect(cloudflare.status).toBe('ready');
    // Half of the key is a mistake in the settings, and should not look as if nothing was wanted.
    expect(serviceWith({ TURN_KEY_ID: 'key-id' }).status).toBe('down');
  });

  it('never writes the key or the password to the log', async () => {
    const lines: string[] = [];
    jest.spyOn(Logger.prototype, 'warn').mockImplementation((...texts: unknown[]) => void lines.push(texts.join(' ')));
    const service = serviceWith({ ...OWN, ...KEY });
    request.mockRejectedValue(new Error('Bearer k1-secret was refused'));
    await service.get();
    expect(lines).toHaveLength(1);
    expect(lines.join()).not.toMatch(/k1-secret|key-id/);
  });
});
