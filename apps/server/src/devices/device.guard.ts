import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { DeviceAccessTokens, DeviceIdentity } from './device-access-tokens.service';
import { DeviceAuthService } from './device-auth.service';

/** deviceToken: the long-lived token from pairing. jwt: a short access token from POST /api/host/token. */
export type DeviceRequest = Request & { device?: DeviceIdentity; deviceAuth?: 'deviceToken' | 'jwt' };

/** Reads "Authorization: Device <token>". */
export function deviceTokenFrom(header: string | undefined): string | null {
  return credentialFrom(header, 'device');
}

function credentialFrom(header: string | undefined, wanted: 'device' | 'bearer'): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === wanted && token ? token : null;
}

/**
 * Guard for routes the host app calls. Use together with @Public(), because these requests carry no
 * Supabase login. Two ways in:
 *  - "Authorization: Bearer <JWT>": checked by signature, time and revocation list, without the database.
 *  - "Authorization: Device <token>": the token from pairing, looked up in the database. Host apps before
 *    0.3.0 send only this, and POST /api/host/token takes only this.
 */
@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(
    private readonly deviceAuth: DeviceAuthService,
    private readonly accessTokens: DeviceAccessTokens,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<DeviceRequest>();
    const jwt = credentialFrom(request.headers.authorization, 'bearer');
    if (jwt) {
      const device = await this.accessTokens.verify(jwt);
      if (!device) throw new UnauthorizedException('Invalid or expired access token');
      request.device = device;
      request.deviceAuth = 'jwt';
      return true;
    }

    const token = deviceTokenFrom(request.headers.authorization);
    if (!token) throw new UnauthorizedException('Missing device token');
    const device = await this.deviceAuth.authenticate(token);
    if (!device) throw new UnauthorizedException('Unknown or unpaired device');
    request.device = { id: device.id, userId: device.userId };
    request.deviceAuth = 'deviceToken';
    return true;
  }
}
