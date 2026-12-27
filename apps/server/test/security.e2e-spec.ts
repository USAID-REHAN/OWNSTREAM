import { AGENT_FOLDER } from '@ownstream/shared';
import { HELP_TEXT } from '../src/telegram/telegram.service';
import { bearer, startTestApp, TEST_PASSWORD, TestApp, TestUser } from './test-app';

/**
 * Integration tests (SCRUM-57): real HTTP requests through the whole server (guards, validation,
 * services, audit) into a real Postgres built from db/neon_schema.sql. Only Supabase login is faked.
 * Test numbers refer to the test plan in the Implementation Plan (section 16).
 */
describe('Ownstream API with two accounts', () => {
  let t: TestApp;
  let a: TestUser;
  let b: TestUser;
  let hostId: string;
  /** The login of the host app on the PC of account A. */
  let hostToken: { Authorization: string };

  /** HH:MM in Karachi, `hours` from now. */
  const karachiTime = (hours: number) => {
    const d = new Date(Date.now() + hours * 3_600_000);
    return d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false });
  };

  beforeAll(async () => {
    t = await startTestApp();
    a = t.addUser();
    b = t.addUser();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('answers health without login and refuses everything else without a valid token', async () => {
    expect((await t.http.get('/api/health').expect(200)).body).toMatchObject({ db: 'up', relay: 'off' });
    await t.http.get('/api/games').expect(401);
    await t.http.get('/api/games').set('Authorization', 'Bearer made-up').expect(401);
    await t.http.get('/api/games').set(bearer(a)).expect(200, []);
  });

  it('refuses fields the API does not know about', async () => {
    const res = await t.http.post('/api/personas').set(bearer(a)).send({ name: 'Helper', systemPrompt: 'Be brief.', userId: b.id }).expect(400);
    expect(JSON.stringify(res.body)).toContain('userId should not exist');
  });

  it('treats SQL in any field as plain text', async () => {
    const attacker = t.addUser();
    const devices = 'SELECT count(*)::int AS n FROM devices';
    const before = await t.db.query(devices);
    for (const sql of ["' OR '1'='1", "'; DROP TABLE personas; --", "' UNION SELECT 1 --", '%']) {
      const q = encodeURIComponent(sql);
      await t.http.get(`/api/games?q=${q}`).set(bearer(attacker)).expect(200, []);
      await t.http.get(`/api/games?genre=${q}`).set(bearer(attacker)).expect(200, []);
      await t.http.patch(`/api/games/${q}`).set(bearer(attacker)).send({}).expect(400);
      await t.http.get('/api/host/games').set('Authorization', `Device ${sql}`).expect(401);
      const saved = await t.http.post('/api/personas').set(bearer(attacker)).send({ name: sql, systemPrompt: sql }).expect(201);
      expect(saved.body).toMatchObject({ name: sql, systemPrompt: sql });
    }
    expect(await t.db.query(devices)).toEqual(before);
  });

  it('answers broken input with 4xx and a message, never with a server error', async () => {
    const user = bearer(t.addUser());
    const persona = (await t.http.post('/api/personas').set(user).send({ name: 'Helper', systemPrompt: 'Be brief.' }).expect(201)).body;
    const change = (body: object) => t.http.patch(`/api/personas/${persona.id}`).set(user).send(body);
    await change({ name: null }).expect(400);
    await change({ name: 'a\u0000b' }).expect(400);
    await t.http.get('/api/games?q=a%00b').set(user).expect(400);
    for (const displayName of [null, '   ', 'a\u0000b']) await t.http.patch('/api/me').set(user).send({ displayName }).expect(400);
    await change({ systemPrompt: 'a'.repeat(300_000) }).expect(413);
    await t.http.post('/api/personas').set(user).set('Content-Type', 'application/json; charset=made-up').send('{}').expect(415);
    await t.http.post('/api/personas').set(user).set('Content-Type', 'application/json').send('{bad').expect(400);
  });

  it('pairs a host; a code works only once (T03) and the token is handed out only once', async () => {
    const created = await t.http.post('/api/host/pairing-code').send({ hostName: 'Desk PC', hostOs: 'Windows 11' }).expect(201);
    const { code, pairingSecret } = created.body as { code: string; pairingSecret: string };

    await t.http.post('/api/devices/pair').set(bearer(a)).send({ code }).expect(201);
    await t.http.post('/api/devices/pair').set(bearer(b)).send({ code }).expect(404);

    const pickup = await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', pairingSecret).expect(200);
    expect(pickup.body).toMatchObject({ status: 'paired', deviceId: expect.any(String), deviceToken: expect.any(String) });
    hostId = pickup.body.deviceId;
    hostToken = { Authorization: `Device ${pickup.body.deviceToken}` };
    await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', pairingSecret).expect(410);
    await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', 'wrong').expect(404);
  });

  it('lets a PC remove itself, and its token stops working at once', async () => {
    const { code, pairingSecret } = (await t.http.post('/api/host/pairing-code').send({ hostName: 'Spare PC' }).expect(201)).body;
    await t.http.post('/api/devices/pair').set(bearer(a)).send({ code }).expect(201);
    const pickup = await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', pairingSecret).expect(200);
    const token = { Authorization: `Device ${pickup.body.deviceToken}` };

    await t.http.get('/api/host/device').set(token).expect(200).expect((res) => expect(res.body.name).toBe('Spare PC'));
    await t.http.delete('/api/host/device').set('Authorization', 'Device made-up').expect(401);
    await t.http.delete('/api/host/device').set(token).expect(204);
    await t.http.get('/api/host/device').set(token).expect(401);
  });

  it('gives the PC a JWT for 15 minutes, takes only the pairing token for it, and stops the JWT when the PC is removed', async () => {
    const { code, pairingSecret } = (await t.http.post('/api/host/pairing-code').send({ hostName: 'JWT PC' }).expect(201)).body;
    await t.http.post('/api/devices/pair').set(bearer(a)).send({ code }).expect(201);
    const pickup = await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', pairingSecret).expect(200);
    const deviceToken = { Authorization: `Device ${pickup.body.deviceToken}` };

    const issued = await t.http.post('/api/host/token').set(deviceToken).expect(200);
    expect(issued.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    const jwt = issued.body.accessToken as string;
    // header.payload.signature, signed with HS256 by this server.
    const [header, payload] = jwt.split('.').slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()));
    expect(header).toMatchObject({ alg: 'HS256', typ: 'JWT' });
    expect(payload).toMatchObject({ typ: 'device', iss: 'ownstream', aud: 'ownstream-host' });
    expect(payload.exp - payload.iat).toBe(900);

    const asJwt = { Authorization: `Bearer ${jwt}` };
    await t.http.get('/api/host/device').set(asJwt).expect(200).expect((res) => expect(res.body.name).toBe('JWT PC'));
    // The JWT cannot make another JWT: only the pairing token can, so a stolen JWT ends in 15 minutes.
    await t.http.post('/api/host/token').set(asJwt).expect(401);
    // A JWT with a changed payload fails the signature check.
    const forged = [jwt.split('.')[0], Buffer.from(JSON.stringify({ ...payload, sub: hostId })).toString('base64url'), jwt.split('.')[2]].join('.');
    await t.http.get('/api/host/device').set('Authorization', `Bearer ${forged}`).expect(401);
    // A Supabase login of the owner is no device JWT.
    await t.http.get('/api/host/device').set(bearer(a)).expect(401);

    // Removing the PC on the website stops its JWT at once, long before it would end by itself.
    await t.http.delete(`/api/devices/${payload.sub}`).set(bearer(a)).expect(204);
    await t.http.get('/api/host/device').set(asJwt).expect(401);
    await t.http.post('/api/host/token').set(deviceToken).expect(401);
  });

  it('tells a paired PC whether a password is the one of its owner, a few times a minute and nobody else', async () => {
    const check = (headers: object, body: object) => t.http.post('/api/host/password-check').set(headers as Record<string, string>).send(body);
    await check({}, { password: TEST_PASSWORD }).expect(401);
    await check(bearer(a), { password: TEST_PASSWORD }).expect(401);

    await check(hostToken, { password: TEST_PASSWORD }).expect(200, { correct: true });
    await check(hostToken, { password: 'wrong' }).expect(200, { correct: false });
    await check(hostToken, { password: { $ne: null } }).expect(400);
    // The five tries of this minute are used up, also for the right password.
    await check(hostToken, { password: TEST_PASSWORD }).expect(429);
  });

  it('refuses an expired pairing code (T04)', async () => {
    const created = await t.http.post('/api/host/pairing-code').send({ hostName: 'Old PC' }).expect(201);
    await t.db.query(`UPDATE pairing_codes SET expires_at = now() - interval '1 minute' WHERE code = $1`, [created.body.code]);

    await t.http.post('/api/devices/pair').set(bearer(a)).send({ code: created.body.code }).expect(404);
  });

  it("gives 404 for every record of another account (T16, security checklist item 2)", async () => {
    const records = {
      games: (await t.http.post('/api/host/games').set(hostToken).send({ title: 'Days Gone', launch: 'steam', launchTarget: 'steam://rungameid/1259420' }).expect(201)).body,
      'stream-profiles': (await t.http.post('/api/stream-profiles').set(bearer(a)).send({ name: '4K 30', width: 3840, height: 2160, frameRate: 30 }).expect(201)).body,
      personas: (await t.http.post('/api/personas').set(bearer(a)).send({ name: 'Helper', systemPrompt: 'Be brief.' }).expect(201)).body,
      conversations: (await t.http.post('/api/conversations').set(bearer(a)).send({ hostDeviceId: hostId, title: 'Chat' }).expect(201)).body,
      'agent-tasks': (await t.http.post('/api/agent-tasks').set(bearer(a)).send({ hostDeviceId: hostId, title: 'Tidy', instruction: 'Sort notes', workspaceFolder: AGENT_FOLDER }).expect(201)).body,
      'alert-rules': (await t.http.post('/api/alert-rules').set(bearer(a)).send({ event: 'host_offline' }).expect(201)).body,
      devices: { id: hostId },
    } as Record<string, { id: string }>;

    // A valid change for each module, so only the ownership check can refuse it.
    const edits: Record<string, object> = {
      games: { notes: 'mine now' },
      'stream-profiles': { frameRate: 60 },
      personas: { name: 'Mine' },
      conversations: { title: 'Mine' },
      'agent-tasks': { action: 'cancel' },
      'alert-rules': { enabled: false },
      devices: { name: 'Mine' },
    };
    for (const [path, record] of Object.entries(records)) {
      const list = await t.http.get(`/api/${path}`).set(bearer(b)).expect(200);
      expect(list.body.map((r: { id: string }) => r.id)).not.toContain(record.id);
      await t.http.patch(`/api/${path}/${record.id}`).set(bearer(b)).send(edits[path]).expect(404);
      await t.http.delete(`/api/${path}/${record.id}`).set(bearer(b)).expect(404);
      // The same change works for the owner, so the 404 above really was the ownership check.
      await t.http.patch(`/api/${path}/${record.id}`).set(bearer(a)).send(edits[path]).expect(200);
    }
    // The records are all still there for their owner.
    await t.http.get('/api/games').set(bearer(a)).expect(200).expect((res) => expect(res.body).toHaveLength(1));
    await t.http.get('/api/devices').set(bearer(a)).expect(200).expect((res) => expect(res.body).toHaveLength(1));

    // Another account cannot start a session on this PC or with this game.
    await t.http.post('/api/sessions').set(bearer(b)).send({ hostDeviceId: hostId, gameId: records.games.id }).expect(404);
    await t.http.post('/api/sessions').set(bearer(a)).send({ hostDeviceId: hostId, gameId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    // Ownstream shares only games: a session without a game, which would show the whole desktop, is refused.
    const desktop = await t.http.post('/api/sessions').set(bearer(a)).send({ hostDeviceId: hostId }).expect(400);
    expect(desktop.body.message.join(' ')).toMatch(/never the desktop/);
  });

  it('lets only the host app on the PC decide which games exist and what they start (T06)', async () => {
    const [game] = (await t.http.get('/api/games').set(bearer(a)).expect(200)).body as { id: string; hostDeviceId: string }[];
    expect(game.hostDeviceId).toBe(hostId);

    // The owner's own browser login cannot add, remove or redirect a game, and is no device token.
    await t.http.post('/api/games').set(bearer(a)).send({ title: 'Mafia' }).expect(404);
    await t.http.delete(`/api/games/${game.id}`).set(bearer(a)).expect(404);
    await t.http.patch(`/api/games/${game.id}`).set(bearer(a)).send({ launchTarget: 'C:\\Windows\\System32\\calc.exe' }).expect(400);
    await t.http.post('/api/host/games').set(bearer(a)).send({ title: 'Mafia', launch: 'command', launchTarget: 'calc' }).expect(401);
    await t.http.get('/api/host/games').expect(401);

    // A PC of another account sees nothing of it and cannot change it.
    const { code, pairingSecret } = (await t.http.post('/api/host/pairing-code').send({ hostName: 'PC of B' }).expect(201)).body;
    await t.http.post('/api/devices/pair').set(bearer(b)).send({ code }).expect(201);
    const pickup = await t.http.get(`/api/host/pairing-status/${code}`).set('X-Pairing-Secret', pairingSecret).expect(200);
    const other = { Authorization: `Device ${pickup.body.deviceToken}` };
    await t.http.get('/api/host/games').set(other).expect(200, { games: [] });
    await t.http.patch(`/api/host/games/${game.id}`).set(other).send({ title: 'Mine' }).expect(404);
    await t.http.delete(`/api/host/games/${game.id}`).set(other).expect(404);

    // The PC itself can.
    const body = { title: 'Mafia II', launch: 'exe', launchTarget: 'D:\\Games\\Mafia II\\mafia2.exe' };
    const added = (await t.http.post('/api/host/games').set(hostToken).send(body).expect(201)).body as { id: string };
    await t.http.post('/api/host/games').set(hostToken).send({ ...body, launchTarget: body.launchTarget.toUpperCase().replace('.EXE', '.exe') }).expect(409);
    await t.http.patch(`/api/host/games/${added.id}`).set(hostToken).send({ title: 'Mafia 2' }).expect(200);
    await t.http.delete(`/api/host/games/${added.id}`).set(hostToken).expect(204);
    await t.http.get('/api/host/games').set(hostToken).expect(200).expect((res) => expect(res.body.games).toHaveLength(1));
  });

  it('refuses a session outside the allowed hours with a clear message (T15)', async () => {
    const rule = await t.http
      .post('/api/access-rules')
      .set(bearer(a))
      .send({ ruleType: 'allowed_hours', settings: { start: karachiTime(2), end: karachiTime(3) } })
      .expect(201);
    const [game] = (await t.http.get('/api/games').set(bearer(a)).expect(200)).body as { id: string }[];
    const request = { hostDeviceId: hostId, gameId: game.id };

    const refused = await t.http.post('/api/sessions').set(bearer(a)).send(request).expect(403);
    expect(refused.body.message).toMatch(/allowed/i);

    // With the rule gone, the request gets as far as the PC, which is not connected in this test.
    await t.http.delete(`/api/access-rules/${rule.body.id}`).set(bearer(a)).expect(204);
    const offline = await t.http.post('/api/sessions').set(bearer(a)).send(request).expect(409);
    expect(offline.body.message).toBe('Your PC is offline');
    await t.http.get('/api/sessions').set(bearer(a)).expect(200, []);
  });

  it('writes pairing, rule changes and refusals to the audit log, with the record ID', async () => {
    const rows: Array<{ action: string; entity_id: string | null }> = await t.db.query(
      'SELECT action, entity_id FROM audit_log WHERE user_id = $1 ORDER BY id',
      [a.id],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['device.pair_claimed', 'device.paired', 'alert_rule.created', 'access_rule.created', 'access_rule.deleted', 'session.refused']),
    );
    expect(rows.find((r) => r.action === 'device.paired')?.entity_id).toBe(hostId);
    // Failed calls by the other account were not logged as changes.
    const other: Array<{ action: string }> = await t.db.query('SELECT action FROM audit_log WHERE user_id = $1', [b.id]);
    expect(other.map((r) => r.action)).not.toContain('alert_rule.deleted');
  });

  it('shows each user only their own history, newest first and in pages (FR-10)', async () => {
    await t.http.get('/api/audit-log').expect(401);
    const { body: all } = await t.http.get('/api/audit-log?limit=100').set(bearer(a)).expect(200);
    const ids = all.map((e: { id: string }) => Number(e.id));
    expect(ids).toEqual([...ids].sort((x, y) => y - x));
    expect(all.map((e: { action: string }) => e.action)).toContain('device.paired');
    expect(Object.keys(all[0]).sort()).toEqual(['action', 'createdAt', 'entity', 'id', 'ip']);

    const first = (await t.http.get('/api/audit-log?limit=2').set(bearer(a)).expect(200)).body;
    const next = (await t.http.get(`/api/audit-log?limit=2&before=${first[1].id}`).set(bearer(a)).expect(200)).body;
    expect([...first, ...next]).toEqual(all.slice(0, 4));

    const others = (await t.http.get('/api/audit-log?limit=100').set(bearer(b)).expect(200)).body.map((e: { id: string }) => Number(e.id));
    expect(others.filter((id: number) => ids.includes(id))).toEqual([]);
    await t.http.get('/api/audit-log?limit=1000').set(bearer(a)).expect(400);
    await t.http.get('/api/audit-log?before=1%20or%201=1').set(bearer(a)).expect(400);
    // Nobody can change it.
    await t.http.delete(`/api/audit-log/${all[0].id}`).set(bearer(a)).expect(404);
  });

  it('accepts Telegram updates only with the webhook secret', async () => {
    const update = { update_id: 1, message: { text: '/help', chat: { id: 42, type: 'private' } } };
    await t.http.post('/api/telegram/webhook').send(update).expect(401);
    await t.http.post('/api/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'wrong').send(update).expect(401);
    await t.http
      .post('/api/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', 'e2e-webhook-secret')
      .send(update)
      .expect(200, { method: 'sendMessage', chat_id: 42, text: HELP_TEXT });
    // No bot token in the tests, so link codes are refused cleanly.
    await t.http.post('/api/telegram/link-code').set(bearer(a)).expect(503);
  });
});
