import { bearer, startTestApp, TestApp } from './test-app';

describe('Admin routes', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('answers only an admin, and stops at once when the role is taken away', async () => {
    const user = t.addUser();
    // A user may change the own user_metadata, so a role written there must not count.
    const pretender = t.addUser({ own: { role: 'admin' } });
    const admin = t.addUser({ app: { role: 'admin' } });

    await t.http.get('/api/admin/accounts').expect(401);
    await t.http.get('/api/admin/accounts').set(bearer(user)).expect(403);
    await t.http.get('/api/admin/accounts').set(bearer(pretender)).expect(403);
    await t.http.get('/api/admin/accounts').set(bearer(admin)).expect(200);
    await t.http.get('/api/admin/accounts?page=0').set(bearer(admin)).expect(400);

    t.setAppMetadata(admin, {});
    await t.http.get('/api/admin/accounts').set(bearer(admin)).expect(403);
  });

  it('counts what each account has saved, and shows nothing private', async () => {
    const admin = t.addUser({ app: { role: 'admin' } });
    const user = t.addUser();
    // The other test files use the same database, so the totals are compared with the ones before.
    const { totals: before } = (await t.http.get('/api/admin/accounts').set(bearer(admin)).expect(200)).body;
    await t.db.query(`INSERT INTO devices (user_id, name, is_online) VALUES ($1, 'Secret PC name', true), ($1, 'Second', false)`, [user.id]);
    await t.db.query(`INSERT INTO games (user_id, title) VALUES ($1, 'Secret game')`, [user.id]);

    const { body, text } = await t.http.get('/api/admin/accounts').set(bearer(admin)).expect(200);
    expect(body.totals).toEqual({ pcs: before.pcs + 2, pcsOnline: before.pcsOnline + 1, games: before.games + 1, sessions: before.sessions });
    const find = (id: string) => body.accounts.find((account: { id: string }) => account.id === id);
    // The fake Supabase has no profiles, so the name is missing, and the page says so.
    expect(find(user.id)).toMatchObject({ email: `${user.id}@example.test`, displayName: null, isAdmin: false, pcs: 2, games: 1, sessions: 0 });
    expect(find(admin.id)).toMatchObject({ isAdmin: true, pcs: 0, games: 0, sessions: 0 });
    expect(text).not.toContain('Secret');
  });
});
