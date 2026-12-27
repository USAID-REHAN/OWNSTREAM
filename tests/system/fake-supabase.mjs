// A small stand-in for Supabase, for tests only: email and password logins, and the profiles table.
// It speaks just enough of the real API for supabase-js in the website and in the server, and keeps
// everything in memory. It is never used outside the system tests.
import { randomInt, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export const SERVICE_KEY = 'test-service-role-key';
export const ANON_KEY = 'test-anon-key';

export async function startFakeSupabase(port = 0) {
  const users = new Map(); // id -> { id, email, password, name }
  const profiles = new Map(); // id -> row
  /** Like the live project: signUps.confirm asks for the code from an email, signUps.refuse is the hook of supabase_schema.sql. */
  const signUps = { confirm: false, refuse: () => null };
  const codes = new Map(); // email -> the code that was "sent" last
  const access = new Map(); // access token -> user id
  const refresh = new Map(); // refresh token -> user id

  const publicUser = (u) => ({
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    app_metadata: { provider: 'email', ...u.appMetadata },
    user_metadata: { display_name: u.name },
    created_at: u.createdAt,
    last_sign_in_at: u.lastSignInAt,
  });

  function addUser(email, password, name) {
    const user = { id: randomUUID(), email: email.toLowerCase(), password, name, createdAt: new Date().toISOString() };
    users.set(user.id, user);
    profiles.set(user.id, { id: user.id, display_name: name, avatar_url: null, telegram_chat_id: null, created_at: user.createdAt, updated_at: user.createdAt });
    return user;
  }

  // supabase-js reads the expiry time from the token, so it has to look like a JWT.
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  function newSession(user) {
    user.lastSignInAt = new Date().toISOString();
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp: expiresAt, jti: randomUUID() })}.${part('test')}`;
    const refreshToken = randomUUID();
    access.set(token, user.id);
    refresh.set(refreshToken, user.id);
    return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, refresh_token: refreshToken, user: publicUser(user) };
  }

  const sendCode = (email) => codes.set(String(email).toLowerCase(), String(randomInt(100_000, 1_000_000)));
  const fail = (status, code, message) => ({ status, body: { code: status, error_code: code, msg: message } });

  function auth(method, path, query, body, token) {
    const user = users.get(access.get(token));
    if (path === '/token' && query.get('grant_type') === 'password') {
      const found = [...users.values()].find((u) => u.email === String(body.email).toLowerCase() && u.password === body.password);
      if (found?.unconfirmed) return fail(400, 'email_not_confirmed', 'Email not confirmed');
      return found ? { body: newSession(found) } : fail(400, 'invalid_credentials', 'Invalid login credentials');
    }
    if (path === '/token' && query.get('grant_type') === 'refresh_token') {
      const found = users.get(refresh.get(body.refresh_token));
      return found ? { body: newSession(found) } : fail(400, 'refresh_token_not_found', 'Invalid Refresh Token');
    }
    if (path === '/signup') {
      const refusal = signUps.refuse(body.email);
      if (refusal) return { status: 403, body: { code: 403, msg: refusal } };
      if ([...users.values()].some((u) => u.email === String(body.email).toLowerCase())) return fail(422, 'user_already_exists', 'User already registered');
      const user = addUser(body.email, body.password, body.data?.display_name ?? body.email.split('@')[0]);
      if (!signUps.confirm) return { body: newSession(user) };
      user.unconfirmed = true;
      sendCode(user.email);
      return { body: { ...publicUser(user), identities: [{ provider: 'email' }] } };
    }
    if (path === '/resend') {
      sendCode(body.email);
      return { body: {} };
    }
    if (path === '/verify') {
      const found = [...users.values()].find((u) => u.email === String(body.email).toLowerCase());
      if (!found || codes.get(found.email) !== body.token) return fail(403, 'otp_expired', 'Token has expired or is invalid');
      codes.delete(found.email);
      found.unconfirmed = false;
      return { body: newSession(found) };
    }
    if (path === '/user' && method === 'GET') return user ? { body: publicUser(user) } : fail(403, 'bad_jwt', 'invalid JWT');
    if (path === '/user' && method === 'PUT') {
      if (!user) return fail(403, 'bad_jwt', 'invalid JWT');
      if (body.password) user.password = body.password;
      return { body: publicUser(user) };
    }
    if (path === '/logout') return { status: 204 };
    if (path === '/recover') return { body: {} };
    if (path === '/admin/users' && method === 'GET' && token === SERVICE_KEY) {
      const page = Number(query.get('page') || 1);
      const perPage = Number(query.get('per_page') || 50);
      const newestFirst = [...users.values()].reverse();
      const lastPage = Math.max(1, Math.ceil(users.size / perPage));
      return {
        headers: { 'x-total-count': String(users.size), link: `</admin/users?page=${lastPage}&per_page=${perPage}>; rel="last"` },
        body: { users: newestFirst.slice((page - 1) * perPage, page * perPage).map(publicUser), aud: 'authenticated' },
      };
    }
    if (path.startsWith('/admin/users/') && token === SERVICE_KEY) {
      const id = path.split('/').pop();
      const found = users.get(id);
      if (!found) return fail(404, 'user_not_found', 'User not found');
      if (method === 'GET') return { body: publicUser(found) };
      if (method === 'PUT') {
        // Like the real one: keys are merged, and null removes a key.
        const merged = { ...found.appMetadata, ...body.app_metadata };
        found.appMetadata = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null));
        return { body: publicUser(found) };
      }
      users.delete(id);
      profiles.delete(id);
      return { body: {} };
    }
    return fail(404, 'not_found', `No fake for ${method} ${path}`);
  }

  /** PostgREST filters as supabase-js sends them: id=eq.VALUE, id=neq.VALUE and id=in.(A,B). */
  function profileRows(query) {
    const filters = [...query].filter(([key]) => key !== 'select');
    return [...profiles.values()].filter((row) =>
      filters.every(([key, filter]) => {
        const [operator, ...rest] = filter.split('.');
        const same = String(row[key]) === rest.join('.');
        if (operator === 'in') return rest.join('.').slice(1, -1).split(',').includes(String(row[key]));
        return operator === 'neq' ? !same : same;
      }),
    );
  }

  function profilesTable(method, query, body, headers) {
    const rows = profileRows(query);
    if (method === 'PATCH') rows.forEach((row) => Object.assign(row, body));
    if (method === 'PATCH' && !String(headers.prefer).includes('return=representation')) return { status: 204 };
    const single = String(headers.accept).includes('vnd.pgrst.object');
    if (single && rows.length !== 1) return { status: 406, body: { code: 'PGRST116', details: `The result contains ${rows.length} rows`, message: 'JSON object requested' } };
    return { body: single ? rows[0] : rows };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();

    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : {};
    const token = (req.headers.authorization ?? '').replace(/^Bearer /i, '');

    let answer = { status: 404, body: { message: 'not found' } };
    if (url.pathname.startsWith('/auth/v1')) answer = auth(req.method, url.pathname.slice('/auth/v1'.length), url.searchParams, body, token);
    else if (url.pathname === '/rest/v1/profiles') {
      answer = token === SERVICE_KEY ? profilesTable(req.method, url.searchParams, body, req.headers) : { status: 401, body: { message: 'only the server may read this' } };
    }
    res.writeHead(answer.status ?? 200, { 'Content-Type': 'application/json', ...answer.headers });
    res.end(answer.body === undefined ? undefined : JSON.stringify(answer.body));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

  return { url: `http://localhost:${server.address().port}`, addUser, users, profiles, signUps, codes, stop: () => new Promise((resolve) => server.close(resolve)) };
}
