import { createHmac, generateKeyPairSync, KeyObject, sign } from 'node:crypto';
import { clusterNode, configWith } from '../cluster/fake-redis.testing';
import { base64url, decodeJwt, JwtClaims, JwtError, keyFromJwk, signHs256, verifyJwt } from './jwt';
import { SupabaseJwtVerifier, USER_TOKEN_LIFETIME_MS } from './supabase-jwt.service';

const SUPABASE = 'https://project.supabase.co';
const USER = '11111111-1111-4111-8111-111111111111';
const now = () => Math.floor(Date.now() / 1000);

/** Signs like Supabase does: ES256 with a kid, the signature as r and s (IEEE P1363). */
function es256(claims: JwtClaims, key: KeyObject, header: Record<string, unknown> = { alg: 'ES256', typ: 'JWT', kid: 'key-1' }): string {
  const signed = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  return `${signed}.${sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'ES256', use: 'sig' };
const login = (extra: JwtClaims = {}): JwtClaims => ({ iss: `${SUPABASE}/auth/v1`, aud: 'authenticated', role: 'authenticated', sub: USER, email: 'a@b.c', iat: now(), exp: now() + 3600, ...extra });

describe('JWT', () => {
  const secret = Buffer.from('a-secret-of-thirty-two-characters!!');
  const hs = { key: () => ({ algorithm: 'HS256' as const, key: secret }) };

  it('signs and checks HS256, and reads the three parts', async () => {
    const token = signHs256({ sub: 'pc-1', exp: now() + 60 }, secret, 'k1');
    expect(token.split('.')).toHaveLength(3);
    expect(decodeJwt(token).header).toEqual({ alg: 'HS256', typ: 'JWT', kid: 'k1' });
    await expect(verifyJwt(token, hs)).resolves.toMatchObject({ sub: 'pc-1' });
  });

  it('refuses a changed payload, an expired token, the wrong issuer or audience', async () => {
    const token = signHs256({ sub: 'pc-1', iss: 'ownstream', aud: 'host', exp: now() + 60 }, secret);
    const [header, , signature] = token.split('.');
    await expect(verifyJwt(`${header}.${base64url(JSON.stringify({ sub: 'pc-2', exp: now() + 60 }))}.${signature}`, hs)).rejects.toThrow('Bad signature');
    await expect(verifyJwt(signHs256({ exp: now() - 120 }, secret), hs)).rejects.toThrow('Expired');
    await expect(verifyJwt(signHs256({ sub: 'x' }, secret), hs)).rejects.toThrow('Expired');
    await expect(verifyJwt(signHs256({ exp: now() + 60, nbf: now() + 600 }, secret), hs)).rejects.toThrow('Not valid yet');
    await expect(verifyJwt(token, { ...hs, issuer: 'someone-else' })).rejects.toThrow('Wrong issuer');
    await expect(verifyJwt(token, { ...hs, audience: 'website' })).rejects.toThrow('Wrong audience');
    await expect(verifyJwt(token, { ...hs, issuer: 'ownstream', audience: 'host' })).resolves.toBeDefined();
  });

  it('accepts a little difference between the clocks', async () => {
    await expect(verifyJwt(signHs256({ exp: now() - 10 }, secret), hs)).resolves.toBeDefined();
  });

  it('checks ES256 with a public key from a JWKS', async () => {
    const key = keyFromJwk(jwk);
    expect(key).toMatchObject({ kid: 'key-1', algorithm: 'ES256' });
    const options = { key: () => ({ algorithm: key!.algorithm, key: key!.key }) };
    await expect(verifyJwt(es256(login(), privateKey), options)).resolves.toMatchObject({ sub: USER });
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    await expect(verifyJwt(es256(login(), other), options)).rejects.toThrow('Bad signature');
  });

  it('is not fooled by "alg: none" or by HS256 signed with the public key', async () => {
    const key = keyFromJwk(jwk)!;
    const options = { key: () => ({ algorithm: key.algorithm, key: key.key }) };
    const body = base64url(JSON.stringify(login()));
    const none = `${base64url(JSON.stringify({ alg: 'none', kid: 'key-1' }))}.${body}.`;
    await expect(verifyJwt(none, options)).rejects.toBeInstanceOf(JwtError);
    // The old trick: take the public key as the HMAC secret and say HS256.
    const header = base64url(JSON.stringify({ alg: 'HS256', kid: 'key-1' }));
    const mac = createHmac('sha256', publicKey.export({ format: 'pem', type: 'spki' })).update(`${header}.${body}`).digest('base64url');
    await expect(verifyJwt(`${header}.${body}.${mac}`, options)).rejects.toThrow('Unknown key or algorithm');
  });

  it('refuses text that is not a token', async () => {
    for (const text of ['', 'abc', 'a.b', 'a.b.c.d', '!!.??.**', `${'a'.repeat(9000)}.b.c`]) expect(() => decodeJwt(text)).toThrow(JwtError);
    expect(keyFromJwk({ kty: 'oct', k: 'secret', kid: 'x' })).toBeNull();
    expect(keyFromJwk({ ...jwk, use: 'enc' })).toBeNull();
  });
});

describe('SupabaseJwtVerifier', () => {
  let node: Awaited<ReturnType<typeof clusterNode>>;
  let verifier: SupabaseJwtVerifier;
  let fetches: number;

  beforeEach(async () => {
    node = await clusterNode('test');
    fetches = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      fetches += 1;
      expect(String(url)).toBe(`${SUPABASE}/auth/v1/.well-known/jwks.json`);
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    });
    verifier = new SupabaseJwtVerifier(configWith({ SUPABASE_URL: `${SUPABASE}/` }) as never, node.revocations);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    return node.stop();
  });

  it('checks the login of the website here, loading the keys of Supabase once', async () => {
    await expect(verifier.check(es256(login(), privateKey))).resolves.toEqual({ result: 'valid', user: { id: USER, email: 'a@b.c' } });
    await expect(verifier.check(es256(login(), privateKey))).resolves.toMatchObject({ result: 'valid' });
    expect(fetches).toBe(1);
    expect(verifier.stats.local).toBe(2);
  });

  it('refuses a token of another project, for another audience, without a signed-in user, or expired', async () => {
    for (const claims of [login({ iss: 'https://other.supabase.co/auth/v1' }), login({ aud: 'something' }), login({ role: 'anon' }), login({ sub: 'not-a-uuid' }), login({ exp: now() - 600 })]) {
      await expect(verifier.check(es256(claims, privateKey))).resolves.toEqual({ result: 'invalid' });
    }
  });

  it('leaves a token with the old shared secret, or an unknown key, to Supabase', async () => {
    await expect(verifier.check(signHs256(login(), Buffer.from('legacy-secret')))).resolves.toEqual({ result: 'unknown' });
    await expect(verifier.check(es256(login(), privateKey, { alg: 'ES256', kid: 'key-9' }))).resolves.toEqual({ result: 'unknown' });
  });

  it('refuses the tokens of a deleted account at once, but not those issued after a new sign up', async () => {
    const before = es256(login({ iat: now() - 10 }), privateKey);
    node.revocations.revoke(USER, USER_TOKEN_LIFETIME_MS);
    await expect(verifier.check(before)).resolves.toEqual({ result: 'invalid' });
    await expect(verifier.check(es256(login({ iat: now() + 5 }), privateKey))).resolves.toMatchObject({ result: 'valid' });
  });
});
