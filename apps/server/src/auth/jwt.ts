import { createHmac, createPublicKey, KeyObject, timingSafeEqual, verify as verifySignature } from 'node:crypto';

/**
 * JSON Web Tokens (RFC 7519), written out with Node's own crypto so each step is visible.
 *
 * A JWT is three base64url parts joined by dots: header.payload.signature
 *  - header:    {"alg":"ES256","kid":"...","typ":"JWT"}, which algorithm and which key signed it
 *  - payload:   the claims, such as sub (who), iat (issued at), exp (expires at), iss (issuer), aud (audience)
 *  - signature: over the bytes "header.payload"
 *
 * Ownstream meets two kinds:
 *  - Supabase signs the login of the website with ES256 (ECDSA P-256). The server checks it with the public
 *    key Supabase publishes (JWKS), so no request to Supabase is needed for each API call.
 *  - The server signs short access tokens for the host app with HS256 (HMAC-SHA-256 with a secret that only
 *    the copies of the server know).
 */

export type JwtAlgorithm = 'HS256' | 'ES256' | 'RS256';

export interface JwtHeader {
  alg: string;
  typ?: string;
  kid?: string;
}

export interface JwtClaims {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  jti?: string;
  [claim: string]: unknown;
}

export class JwtError extends Error {}

const MAX_TOKEN_LENGTH = 8_192;

export const base64url = (data: Buffer | string): string => Buffer.from(data).toString('base64url');

/** Signs claims with HS256. */
export function signHs256(claims: JwtClaims, secret: Buffer, kid?: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', ...(kid ? { kid } : {}) }));
  const payload = base64url(JSON.stringify(claims));
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** Splits and reads a token without trusting it yet. */
export function decodeJwt(token: string): { header: JwtHeader; claims: JwtClaims; signed: string; signature: Buffer } {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) throw new JwtError('Not a token');
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]*$/.test(part))) throw new JwtError('Not a token');
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as JwtHeader;
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as JwtClaims;
    if (typeof header !== 'object' || header === null || typeof claims !== 'object' || claims === null || Array.isArray(claims)) throw new Error();
    return { header, claims, signed: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], 'base64url') };
  } catch {
    throw new JwtError('Not a token');
  }
}

export interface VerifyOptions {
  /**
   * The key for this header, or null when there is none. The allowed algorithm is fixed by the caller, never
   * taken from the token alone: the old "alg: none" and "HS256 with the public key" tricks fail here.
   */
  key: (header: JwtHeader) => { algorithm: JwtAlgorithm; key: KeyObject | Buffer } | null | Promise<{ algorithm: JwtAlgorithm; key: KeyObject | Buffer } | null>;
  issuer?: string;
  audience?: string;
  /** Seconds of difference between the clocks that are still accepted. */
  leewaySeconds?: number;
  now?: number;
}

/** Checks the signature, then the times, the issuer and the audience. Returns the claims, or throws JwtError. */
export async function verifyJwt(token: string, options: VerifyOptions): Promise<JwtClaims> {
  const { header, claims, signed, signature } = decodeJwt(token);
  const chosen = await options.key(header);
  if (!chosen || header.alg !== chosen.algorithm) throw new JwtError('Unknown key or algorithm');
  if (!checkSignature(chosen.algorithm, chosen.key, signed, signature)) throw new JwtError('Bad signature');

  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const leeway = options.leewaySeconds ?? 30;
  if (typeof claims.exp !== 'number' || claims.exp + leeway < now) throw new JwtError('Expired');
  if (typeof claims.nbf === 'number' && claims.nbf - leeway > now) throw new JwtError('Not valid yet');
  if (typeof claims.iat === 'number' && claims.iat - leeway > now) throw new JwtError('Issued in the future');
  if (options.issuer !== undefined && claims.iss !== options.issuer) throw new JwtError('Wrong issuer');
  if (options.audience !== undefined) {
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(options.audience)) throw new JwtError('Wrong audience');
  }
  return claims;
}

function checkSignature(algorithm: JwtAlgorithm, key: KeyObject | Buffer, signed: string, signature: Buffer): boolean {
  if (algorithm === 'HS256') {
    if (!Buffer.isBuffer(key)) return false;
    const expected = createHmac('sha256', key).update(signed).digest();
    return expected.length === signature.length && timingSafeEqual(expected, signature);
  }
  if (Buffer.isBuffer(key)) return false;
  // A JWT carries an ECDSA signature as r and s side by side (IEEE P1363), not in the DER form Node expects by default.
  const options = algorithm === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' as const } : key;
  return verifySignature('sha256', Buffer.from(signed), options, signature);
}

/** A public key of a JWKS document (RFC 7517). Only EC P-256 and RSA keys for signing are taken. */
export function keyFromJwk(jwk: Record<string, unknown>): { kid: string; algorithm: JwtAlgorithm; key: KeyObject } | null {
  if (typeof jwk.kid !== 'string' || (jwk.use !== undefined && jwk.use !== 'sig')) return null;
  const algorithm: JwtAlgorithm | null = jwk.kty === 'EC' && jwk.crv === 'P-256' ? 'ES256' : jwk.kty === 'RSA' ? 'RS256' : null;
  if (!algorithm || (jwk.alg !== undefined && jwk.alg !== algorithm)) return null;
  try {
    const { kty, crv, x, y, n, e } = jwk;
    const key = createPublicKey({ key: (algorithm === 'ES256' ? { kty, crv, x, y } : { kty, n, e }) as never, format: 'jwk' });
    return { kid: jwk.kid, algorithm, key };
  } catch {
    return null;
  }
}
