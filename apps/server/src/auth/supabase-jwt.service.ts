import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { KeyObject } from 'node:crypto';
import { RevocationList } from '../cluster/revocation-list.service';
import type { EnvironmentVariables } from '../config/env.validation';
import type { AuthUser } from './auth-user';
import { JwtAlgorithm, JwtError, keyFromJwk, verifyJwt } from './jwt';

/** Supabase may add a new key at any time; an unknown kid loads the list again, but at most this often. */
const RELOAD_AFTER_UNKNOWN_KID_MS = 60_000;
/** Keys that were dropped by Supabase stop working within this time. */
const KEYS_MAX_AGE_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 5_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Supabase access tokens live one hour. A revocation has to last that long. */
export const USER_TOKEN_LIFETIME_MS = 60 * 60_000;

/** valid: the token is good. invalid: it is not. unknown: it cannot be checked here, so ask Supabase. */
export type LocalCheck = { result: 'valid'; user: AuthUser } | { result: 'invalid' } | { result: 'unknown' };

/**
 * Checks the login token of the website (a JWT that Supabase signs with ES256) right here, with the public
 * keys from Supabase's JWKS endpoint. Before, every API call asked Supabase over the internet who the token
 * belongs to (about 100 to 300 ms); now it is a signature check of well under a millisecond.
 *
 * The token must be signed by a key of the list, not expired, issued by this Supabase project for a signed-in
 * user ("authenticated"), and its user must not be on the revocation list (account deleted).
 * A project with the old shared secret (HS256), or a JWKS that cannot be loaded, gives "unknown", and the
 * caller falls back to asking Supabase, as before.
 */
@Injectable()
export class SupabaseJwtVerifier {
  private readonly logger = new Logger('SupabaseJwt');
  private readonly jwksUrl: string;
  private readonly issuer: string;
  private keys = new Map<string, { algorithm: JwtAlgorithm; key: KeyObject }>();
  private loadedAt = 0;
  private lastTry = 0;
  private loading: Promise<void> | null = null;
  readonly stats = { local: 0, fallback: 0 };

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly revocations: RevocationList,
  ) {
    const base = config.get('SUPABASE_URL', { infer: true }).replace(/\/+$/, '');
    this.issuer = `${base}/auth/v1`;
    this.jwksUrl = `${base}/auth/v1/.well-known/jwks.json`;
  }

  async check(token: string): Promise<LocalCheck> {
    let header: { alg?: string; kid?: string } = {};
    try {
      const claims = await verifyJwt(token, {
        issuer: this.issuer,
        audience: 'authenticated',
        key: async (h) => {
          header = h;
          return h.kid && h.alg !== 'HS256' ? this.keyFor(h.kid) : null;
        },
      });
      const { sub, email, role, iat } = claims;
      if (typeof sub !== 'string' || !UUID.test(sub) || role !== 'authenticated') return { result: 'invalid' };
      if (this.revocations.isRevoked(sub, typeof iat === 'number' ? iat * 1000 : 0)) return { result: 'invalid' };
      this.stats.local += 1;
      return { result: 'valid', user: { id: sub, email: typeof email === 'string' ? email : null } };
    } catch (err) {
      if (!(err instanceof JwtError)) throw err;
      // Signed with the shared secret, or with a key this server could not load: Supabase has to decide.
      if (err.message === 'Unknown key or algorithm' && (header.alg === 'HS256' || this.keys.size === 0 || !header.kid || !this.keys.has(header.kid))) {
        this.stats.fallback += 1;
        return { result: 'unknown' };
      }
      return { result: 'invalid' };
    }
  }

  private async keyFor(kid: string): Promise<{ algorithm: JwtAlgorithm; key: KeyObject } | null> {
    const now = Date.now();
    const stale = now - this.loadedAt > KEYS_MAX_AGE_MS;
    if ((stale || !this.keys.has(kid)) && now - this.lastTry > (stale ? 0 : RELOAD_AFTER_UNKNOWN_KID_MS)) await this.load();
    return this.keys.get(kid) ?? null;
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      this.lastTry = Date.now();
      try {
        const response = await fetch(this.jwksUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'error' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { keys } = (await response.json()) as { keys?: unknown };
        const found = (Array.isArray(keys) ? keys : []).map((jwk) => keyFromJwk(jwk as Record<string, unknown>)).filter((key) => key !== null);
        this.keys = new Map(found.map(({ kid, algorithm, key }) => [kid, { algorithm, key }]));
        this.loadedAt = Date.now();
      } catch (err) {
        this.logger.warn(`The public keys of Supabase could not be loaded: ${(err as Error).message}`);
      }
    })().finally(() => (this.loading = null));
    return this.loading;
  }
}
