import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hkdfSync, randomUUID } from 'node:crypto';
import type { Subscription } from 'rxjs';
import { decodeJwt, JwtError, signHs256, verifyJwt } from '../auth/jwt';
import { RevocationList } from '../cluster/revocation-list.service';
import type { EnvironmentVariables } from '../config/env.validation';
import { DeviceEvents } from './device-events.service';

/** Short, so a copied token is of little use: the host app asks for a new one before this runs out. */
export const DEVICE_JWT_LIFETIME_SECONDS = 15 * 60;
const ISSUER = 'ownstream';
const AUDIENCE = 'ownstream-host';
const KEY_ID = 'device-hs256-1';

export interface DeviceIdentity {
  id: string;
  userId: string;
}

export interface DeviceAccessToken {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

/**
 * Access tokens for the host app (JWT, HS256).
 *
 * The device token that the PC got at pairing is long-lived and acts like a refresh token: it is only sent to
 * POST /api/host/token, which checks it in the database and returns a JWT for 15 minutes. All other calls of
 * the host app carry that JWT, which every copy of the server can check by itself, without the database:
 * HMAC-SHA-256 with a secret that only the servers know (JWT_SECRET, or derived from DEVICE_TOKEN_PEPPER).
 *
 * Unpairing a PC or deleting the account must stop its JWT at once, not after 15 minutes. That is what the
 * revocation list does, with its Bloom filter in front.
 */
@Injectable()
export class DeviceAccessTokens implements OnModuleInit, OnModuleDestroy {
  private readonly secret: Buffer;
  private readonly subscriptions: Subscription[] = [];

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly revocations: RevocationList,
    private readonly events: DeviceEvents,
  ) {
    const own = config.get('JWT_SECRET', { infer: true });
    // Every copy of the server derives the same key from the same pepper, so no new setting is needed on Render.
    this.secret = own
      ? Buffer.from(own, 'utf8')
      : Buffer.from(hkdfSync('sha256', config.get('DEVICE_TOKEN_PEPPER', { infer: true }), 'ownstream', 'device-jwt-v1', 32));
  }

  onModuleInit(): void {
    const lifetimeMs = DEVICE_JWT_LIFETIME_SECONDS * 1000;
    this.subscriptions.push(
      this.events.revoked$.subscribe(({ deviceId }) => this.revocations.revoke(deviceId, lifetimeMs)),
      this.events.accountDeleted$.subscribe(({ userId }) => this.revocations.revoke(userId, lifetimeMs)),
    );
  }

  onModuleDestroy(): void {
    this.subscriptions.forEach((s) => s.unsubscribe());
  }

  issue(device: DeviceIdentity, now = Date.now()): DeviceAccessToken {
    const iat = Math.floor(now / 1000);
    const claims = { iss: ISSUER, aud: AUDIENCE, sub: device.id, uid: device.userId, typ: 'device', iat, exp: iat + DEVICE_JWT_LIFETIME_SECONDS, jti: randomUUID() };
    return { accessToken: signHs256(claims, this.secret, KEY_ID), tokenType: 'Bearer', expiresIn: DEVICE_JWT_LIFETIME_SECONDS };
  }

  /** The PC of a valid token, or null. */
  async verify(token: string, now = Date.now()): Promise<DeviceIdentity | null> {
    try {
      const claims = await verifyJwt(token, {
        issuer: ISSUER,
        audience: AUDIENCE,
        now,
        leewaySeconds: 5,
        key: (header) => (header.kid === KEY_ID ? { algorithm: 'HS256', key: this.secret } : null),
      });
      const { sub, uid, typ, iat } = claims;
      if (typ !== 'device' || typeof sub !== 'string' || typeof uid !== 'string' || typeof iat !== 'number') return null;
      if (this.revocations.isRevoked(sub, iat * 1000, now) || this.revocations.isRevoked(uid, iat * 1000, now)) return null;
      return { id: sub, userId: uid };
    } catch (err) {
      if (err instanceof JwtError) return null;
      throw err;
    }
  }

  /** True when the text looks like a JWT (three parts), so the guard knows which check to use. */
  static looksLikeJwt(token: string): boolean {
    try {
      decodeJwt(token);
      return true;
    } catch {
      return false;
    }
  }
}
