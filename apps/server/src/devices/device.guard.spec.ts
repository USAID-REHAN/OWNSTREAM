import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { clusterNode, configWith } from '../cluster/fake-redis.testing';
import type { DeviceEntity } from '../database/entities';
import { DeviceAccessTokens, DEVICE_JWT_LIFETIME_SECONDS } from './device-access-tokens.service';
import type { DeviceAuthService } from './device-auth.service';
import { DeviceEvents } from './device-events.service';
import { DeviceGuard, DeviceRequest, deviceTokenFrom } from './device.guard';

function contextWith(request: Partial<DeviceRequest>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('DeviceGuard', () => {
  let authenticate: jest.Mock;
  let guard: DeviceGuard;
  let tokens: DeviceAccessTokens;
  let events: DeviceEvents;
  let node: Awaited<ReturnType<typeof clusterNode>>;

  beforeEach(async () => {
    authenticate = jest.fn(async () => null);
    node = await clusterNode('test');
    events = new DeviceEvents();
    tokens = new DeviceAccessTokens(configWith({ DEVICE_TOKEN_PEPPER: 'pepper-pepper-pepper-1234' }) as never, node.revocations, events);
    tokens.onModuleInit();
    guard = new DeviceGuard({ authenticate } as unknown as DeviceAuthService, tokens);
  });
  afterEach(() => {
    tokens.onModuleDestroy();
    return node.stop();
  });

  it('reads only the "Device" authorization scheme', () => {
    expect(deviceTokenFrom('Device abc')).toBe('abc');
    expect(deviceTokenFrom('device abc')).toBe('abc');
    expect(deviceTokenFrom('Bearer abc')).toBeNull();
    expect(deviceTokenFrom('Device')).toBeNull();
    expect(deviceTokenFrom(undefined)).toBeNull();
  });

  it('refuses a request without a device token', async () => {
    await expect(guard.canActivate(contextWith({ headers: {} }))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses an unknown or unpaired token', async () => {
    const request = { headers: { authorization: 'Device old-token' } };

    await expect(guard.canActivate(contextWith(request))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(authenticate).toHaveBeenCalledWith('old-token');
  });

  it('puts the paired device on the request', async () => {
    authenticate.mockResolvedValue({ id: 'd1', userId: 'user-1', name: 'Desk PC' } as DeviceEntity);
    const request: Partial<DeviceRequest> = { headers: { authorization: 'Device good-token' } };

    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(request.device).toEqual({ id: 'd1', userId: 'user-1' });
    expect(request.deviceAuth).toBe('deviceToken');
  });

  it('takes a JWT from POST /api/host/token without asking the database', async () => {
    const { accessToken, expiresIn } = tokens.issue({ id: 'd1', userId: 'user-1' });
    expect(expiresIn).toBe(DEVICE_JWT_LIFETIME_SECONDS);
    const request: Partial<DeviceRequest> = { headers: { authorization: `Bearer ${accessToken}` } };

    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(request).toMatchObject({ device: { id: 'd1', userId: 'user-1' }, deviceAuth: 'jwt' });
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses a JWT that is changed, expired, or of a PC that was unpaired since', async () => {
    const { accessToken } = tokens.issue({ id: 'd1', userId: 'user-1' });
    const [header, , signature] = accessToken.split('.');
    const forged = `${header}.${Buffer.from(JSON.stringify({ sub: 'd2', uid: 'user-2', typ: 'device' })).toString('base64url')}.${signature}`;
    const old = tokens.issue({ id: 'd1', userId: 'user-1' }, Date.now() - (DEVICE_JWT_LIFETIME_SECONDS + 60) * 1000).accessToken;
    for (const token of [forged, old, 'a.b.c']) {
      await expect(guard.canActivate(contextWith({ headers: { authorization: `Bearer ${token}` } }))).rejects.toBeInstanceOf(UnauthorizedException);
    }

    events.deviceRevoked({ deviceId: 'd1', userId: 'user-1' } as never);
    await expect(guard.canActivate(contextWith({ headers: { authorization: `Bearer ${accessToken}` } }))).rejects.toBeInstanceOf(UnauthorizedException);
    // Another PC of the same account goes on working.
    const other = tokens.issue({ id: 'd3', userId: 'user-1' }).accessToken;
    await expect(guard.canActivate(contextWith({ headers: { authorization: `Bearer ${other}` } }))).resolves.toBe(true);
  });
});
