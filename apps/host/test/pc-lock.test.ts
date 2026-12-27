import { afterEach, describe, expect, it } from 'vitest';
import { parseCommand } from '../src/core/host-state';
import { LockScreen, PcLock, WRONG_PASSWORD } from '../src/core/pc-lock';
import { ApiError } from '../src/core/server-api';
import { LastResort, LockRules, Surroundings, WEBSITE_INPUT } from '../src/lock/lock-rules';
import { tagged } from '../src/stream/windows-input';
import { MemoryVault } from '../src/test-vaults';
import { startHost, TestHost, until } from './helpers/host';

class FakeScreen implements LockScreen {
  covered = false;
  problem: string | null = null;
  async cover() {
    if (!this.problem) this.covered = true;
    return this.problem;
  }
  uncover() {
    this.covered = false;
  }
}

function newLock(vault = new MemoryVault()) {
  const screen = new FakeScreen();
  const account = { password: 'my password', online: true, asked: 0 };
  const clock = { now: 1_000_000 };
  const remembered: boolean[] = [];
  const log: string[] = [];
  const lock = new PcLock({
    screen,
    vault,
    isPassword: async (password) => {
      account.asked += 1;
      if (!account.online) throw new ApiError('The server cannot be reached', null);
      return password === account.password;
    },
    remember: (locked) => remembered.push(locked),
    onChange: () => undefined,
    log: (text) => log.push(text),
    now: () => clock.now,
  });
  return { lock, screen, vault, account, clock, remembered, log };
}

describe('The lock of the PC', () => {
  it('asks for the password the first time only, and takes only the one of the account', async () => {
    const { lock, screen, account } = newLock();
    expect(await lock.lock(null)).toMatch(/Enter the password/);
    expect(await lock.lock('wrong')).toBe(WRONG_PASSWORD);
    expect(screen.covered).toBe(false);
    expect(await lock.lock(account.password)).toBeNull();
    expect(screen.covered).toBe(true);
    expect(await lock.unlock(account.password)).toBeNull();
    expect(screen.covered).toBe(false);
    expect(await lock.lock(null)).toBeNull();
    expect(lock.view).toEqual({ available: true, ready: true, locked: true });
  });

  it('never locks with a password the server could not check', async () => {
    const { lock, screen, account } = newLock();
    account.online = false;
    expect(await lock.lock(account.password)).toMatch(/server has to check/);
    expect(screen.covered).toBe(false);
  });

  it('does not lock when the password cannot be kept or the keyboard cannot be guarded', async () => {
    const { lock, screen, vault, account } = newLock();
    vault.save = async () => Promise.reject(new Error('no encryption'));
    expect(await lock.lock(account.password)).toMatch(/cannot keep the password/);
    const other = newLock();
    other.screen.problem = 'No guard';
    expect(await other.lock.lock(other.account.password)).toBe('No guard');
    expect([screen.covered, other.lock.locked, other.remembered.length]).toEqual([false, false, 0]);
  });

  it('unlocks without the internet, and never keeps the password itself', async () => {
    const { lock, screen, vault, account, log } = newLock();
    await lock.lock(account.password);
    account.online = false;
    expect(vault.token).not.toContain(account.password);
    expect(JSON.stringify([lock.view, log])).not.toContain(account.password);
    expect(await lock.unlock('wrong')).toMatch(WRONG_PASSWORD);
    expect(await lock.unlock(account.password)).toBeNull();
    expect(screen.covered).toBe(false);
  });

  it('takes a password that was changed on the website, and drops the old one', async () => {
    const { lock, vault, account } = newLock();
    await lock.lock('my password');
    account.password = 'new password';
    expect(await lock.unlock('new password')).toBeNull();
    await lock.lock(null);
    account.online = false;
    expect(await lock.unlock('my password')).toMatch(WRONG_PASSWORD);
    expect(await lock.unlock('new password')).toBeNull();

    account.online = true;
    await lock.lock(null);
    account.password = 'third password';
    expect(await lock.unlock('new password')).toBeNull();
    await until(() => !lock.view.ready, 'the old password to be dropped');
    expect(vault.token).toBeNull();
  });

  it('makes guessing slow after five wrong passwords, also for the right one', async () => {
    const { lock, account, clock, log } = newLock();
    await lock.lock(account.password);
    for (let i = 0; i < 5; i++) expect(await lock.unlock(`wrong ${i}`)).toBe(WRONG_PASSWORD);
    const asked = account.asked;
    expect(await lock.unlock(account.password)).toBe('Too many wrong passwords. Try again in 15 seconds');
    expect(account.asked).toBe(asked);
    clock.now += 15_000;
    expect(await lock.unlock('wrong again')).toBe(WRONG_PASSWORD);
    clock.now += 15_000;
    expect(await lock.unlock(account.password)).toMatch(/Try again in 15 seconds/);
    clock.now += 15_000;
    expect(await lock.unlock(account.password)).toBeNull();
    expect(log.filter((text) => /wrong password five times/.test(text))).toHaveLength(1);
  });

  it('is locked again after a restart, but not without the saved password', async () => {
    const first = newLock();
    await first.lock.lock(first.account.password);
    const second = newLock(first.vault);
    await second.lock.start(true);
    expect(second.screen.covered).toBe(true);

    const lost = newLock();
    await lost.lock.start(true);
    expect([lost.screen.covered, lost.lock.locked, lost.remembered]).toEqual([false, false, [false]]);
  });

  it('does not stay locked when the PC is unpaired while the lock closes', async () => {
    const { lock, screen, account } = newLock();
    screen.cover = async () => {
      screen.covered = true;
      await lock.forget();
      return null;
    };
    expect(await lock.lock(account.password)).toMatch(/not paired/);
    expect([screen.covered, lock.locked]).toEqual([false, false]);
  });

  it('checks one password at a time', async () => {
    const { lock, account } = newLock();
    await lock.lock(account.password);
    const [first, second] = await Promise.all([lock.unlock('wrong'), lock.unlock('other')]);
    expect(first).toBe(WRONG_PASSWORD);
    expect(second).toMatch(/still being checked/);
  });
});

describe('The keyboard and mouse of a locked PC', () => {
  const DOWN = 0x100;
  const UP = 0x101;
  const around = (change: Partial<Surroundings> = {}): Surroundings => ({
    mode: 'password',
    alt: () => false,
    control: () => false,
    lockInFront: () => true,
    lockUnderPointer: () => true,
    ...change,
  });

  it('lets only the website reach a game under the lock', () => {
    const rules = new LockRules();
    const play = around({ mode: 'play' });
    expect(rules.key(DOWN, 0x41, WEBSITE_INPUT, play)).toBe(true);
    expect(rules.mouse(0x201, WEBSITE_INPUT, play)).toBe(true);
    expect(rules.mouse(0x200, WEBSITE_INPUT, play)).toBe(true);
    for (const tag of [0, 1234]) {
      expect(rules.key(DOWN, 0x41, tag, play)).toBe(false);
      expect(rules.mouse(0x201, tag, play)).toBe(false);
      expect(rules.mouse(0x200, tag, play)).toBe(false);
      expect(rules.mouse(0x20a, tag, play)).toBe(false);
    }
  });

  it('lets somebody type the password, but opens nothing else', () => {
    const rules = new LockRules();
    const press = (key: number, change: Partial<Surroundings> = {}) => rules.key(DOWN, key, 0, around(change));
    for (const key of [0x41, 0x0d, 0x08, 0x09, 0x10, 0x11, 0x12, 0xad]) expect(press(key)).toBe(true);
    // The Windows keys, the sleep key, and the keys that open the browser, the mail program and the calculator.
    for (const key of [0x5b, 0x5c, 0x5f, 0xac, 0xb4, 0xb6, 0xb7]) expect(press(key)).toBe(false);
    for (const key of [0x09, 0x1b, 0x20, 0x73]) expect(press(key, { alt: () => true })).toBe(false);
    expect(press(0x1b, { control: () => true })).toBe(false);
    // Another program came to the front: what is typed must not reach it.
    expect(press(0x41, { lockInFront: () => false })).toBe(false);
    expect(rules.mouse(0x201, 0, around({ lockUnderPointer: () => false }))).toBe(false);
    expect(rules.mouse(0x201, 0, around())).toBe(true);
  });

  it('keeps back a release only when it kept back the press, so no key stays down', () => {
    const rules = new LockRules();
    expect(rules.key(UP, 0x41, 0, around({ mode: 'play' }))).toBe(true);
    expect(rules.key(DOWN, 0x41, 0, around({ mode: 'play' }))).toBe(false);
    expect(rules.key(UP, 0x41, 0, around())).toBe(false);
    expect(rules.key(DOWN, 0x41, 0, around())).toBe(true);
    expect(rules.key(UP, 0x41, 0, around({ mode: 'play' }))).toBe(true);
    expect(rules.mouse(0x204, 0, around({ mode: 'play' }))).toBe(false);
    expect(rules.mouse(0x205, 0, around())).toBe(false);
  });

  it('locks Windows itself for the Task Manager, and for a window that keeps the keyboard, but only once', () => {
    const last = new LastResort();
    const lock = { handle: 1, isLock: true, isTaskManager: false };
    const tasks = { handle: 2, isLock: false, isTaskManager: true };
    const other = { handle: 3, isLock: false, isTaskManager: false };
    const signIn = { handle: 0, isLock: false, isTaskManager: false };
    expect(last.isNeeded(lock, 'password', 0)).toBe(false);
    expect(last.isNeeded(tasks, 'play', 10)).toBe(true);
    // The owner signs in to Windows again and finds the same window: they may use it now.
    expect(last.isNeeded(signIn, 'play', 20)).toBe(false);
    expect(last.isNeeded(tasks, 'play', 30)).toBe(false);
    expect(last.isNeeded(lock, 'password', 40)).toBe(false);
    expect(last.isNeeded(tasks, 'password', 50)).toBe(true);

    expect(last.isNeeded(other, 'password', 1_000)).toBe(false);
    expect(last.isNeeded(other, 'password', 4_000)).toBe(true);
    // A game in front of everything else is what play mode is for.
    expect(last.isNeeded(lock, 'play', 5_000)).toBe(false);
    for (const now of [6_000, 60_000]) expect(last.isNeeded(other, 'play', now)).toBe(false);
    expect(last.isNeeded(other, 'password', 60_250)).toBe(false);
    expect(last.isNeeded(other, 'password', 63_000)).toBe(true);
  });

  it('marks the input of the website where Windows looks for it', () => {
    const inputs = Buffer.alloc(80);
    inputs.writeUInt32LE(1, 0);
    tagged(inputs);
    expect([inputs.readUInt32LE(24), inputs.readUInt32LE(40 + 32)]).toEqual([WEBSITE_INPUT, WEBSITE_INPUT]);
  });
});

describe('The app with a locked PC', () => {
  let host: TestHost;
  let screen: FakeScreen;
  afterEach(() => host.stop());

  const start = async () => {
    screen = new FakeScreen();
    const asked: string[] = [];
    host = await startHost({ lockScreen: screen, lockVault: new MemoryVault(), onAttention: ({ title }) => asked.push(title) });
    expect(await host.controller.run({ cmd: 'lock', password: host.server.ownerPassword })).toBeNull();
    return asked;
  };

  it('asks the real route, and shows no password anywhere', async () => {
    await start();
    expect(host.server.requests).toContain('POST /api/host/password-check');
    expect(host.controller.state.lock.locked).toBe(true);
    expect(JSON.stringify([host.controller.state, host.events, host.server.fromHost])).not.toContain(host.server.ownerPassword);
  });

  it('does nothing for the person at the PC until the password is right, and goes on for the website', async () => {
    await start();
    for (const cmd of ['pause', 'unpair', 'end_session', 'clear_activity'] as const) expect(await host.controller.run({ cmd })).toBe('This PC is locked');
    host.server.setMode('streaming');
    await until(() => host.controller.state.mode === 'streaming', 'the website to switch the mode');
    const played = host.server.requestSession();
    await until(() => host.server.sessions.get(played)?.status === 'active', 'a game from the website');
    expect(await host.controller.run({ cmd: 'unlock', password: 'wrong' })).toBe(WRONG_PASSWORD);
    expect(await host.controller.run({ cmd: 'unlock', password: host.server.ownerPassword })).toBeNull();
    expect(screen.covered).toBe(false);
  });

  it('refuses a session that has to be allowed at the PC, instead of allowing it or waiting', async () => {
    const asked = await start();
    host.server.setMode('streaming');
    await until(() => host.controller.state.mode === 'streaming', 'the website to switch the mode');
    const id = host.server.requestSession({ needsApproval: true });
    await until(() => host.server.sessions.get(id)?.status === 'rejected', 'the refusal');
    expect(host.server.sessions.get(id)?.note).toMatch(/PC is locked/);
    expect(asked).toEqual([]);
  });

  it('opens when this PC is removed on the website', async () => {
    await start();
    host.server.paired = false;
    host.server.host?.disconnect(true);
    await until(() => !host.controller.state.lock.locked, 'the lock to open');
    expect(screen.covered).toBe(false);
    expect(host.controller.state.lock.ready).toBe(false);
  });

  it('does not lock while sharing is paused', async () => {
    screen = new FakeScreen();
    host = await startHost({ lockScreen: screen, lockVault: new MemoryVault() });
    await host.controller.run({ cmd: 'pause' });
    expect(await host.controller.run({ cmd: 'lock', password: host.server.ownerPassword })).toMatch(/Resume sharing first/);
    expect(screen.covered).toBe(false);
  });

  it('takes only a password of a sensible length', async () => {
    await start();
    expect(parseCommand({ cmd: 'lock' })).toEqual({ cmd: 'lock', password: null });
    for (const password of ['', 5, null, 'x'.repeat(201)]) expect(parseCommand({ cmd: 'unlock', password })).toBeNull();
    expect(parseCommand({ cmd: 'lock', password: 'x'.repeat(201) })).toBeNull();
  });
});
