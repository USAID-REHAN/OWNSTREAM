import { afterEach, describe, expect, it } from 'vitest';
import type { Picture } from '../src/core/game-watch';
import { DEFAULT_PREFERENCES, savePreferences } from '../src/core/preferences';
import { duration } from '../src/core/sessions';
import type { StreamEngine, StreamEngineContext } from '../src/core/stream-engine';
import { sleep } from './helpers/fake-ollama';
import { FakeDesktop } from './helpers/fake-desktop';
import { PROGRAM, question, startHost, TestHost, until } from './helpers/host';

const STEAM = 'steam://rungameid/1259420';
const EXE = 'C:\\Games\\Mafia\\game.exe';

/** Writes down what the app asks of the streaming module. */
class TestEngine implements StreamEngine {
  readonly calls: string[] = [];
  readonly signals: unknown[] = [];
  readonly pictures: Picture[] = [];
  averages: { avgFps?: number; avgLatencyMs?: number } = { avgFps: 58.5, avgLatencyMs: 42 };
  context!: StreamEngineContext;
  fail = false;

  async start(session: { sessionId: string }): Promise<void> {
    this.calls.push(`start ${session.sessionId}`);
    if (this.fail) throw new Error('no capture');
  }
  async stop() {
    this.calls.push('stop');
    return this.averages;
  }
  show(picture: Picture): void {
    this.pictures.push(picture);
  }
  onSignal(event: string, payload: unknown): void {
    this.signals.push([event, payload]);
  }
}

describe('game sessions', () => {
  let host: TestHost;
  let engine: TestEngine;
  afterEach(() => host.stop());

  async function start(options: Parameters<typeof startHost>[0] = {}): Promise<void> {
    engine = new TestEngine();
    host = await startHost({
      ...options,
      streamEngine: (context) => {
        engine.context = context;
        return engine;
      },
    });
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
  }
  const session = (id: string) => host.server.sessions.get(id)!;
  const becomes = (id: string, status: string) => until(() => session(id).status === status, `the session to be ${status}`);

  it('starts a Steam game at once and only then accepts the session (T08)', async () => {
    await start();
    const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
    await becomes(id, 'active');
    expect(host.system.launches).toEqual([{ how: 'link', target: STEAM }]);
    await until(() => host.controller.state.session?.status === 'active', 'the banner');
    expect(host.controller.state.session).toMatchObject({ sessionId: id, gameTitle: 'Mafia' });

    await host.controller.run({ cmd: 'end_session' });
    expect(session(id)).toMatchObject({ status: 'ended', avgFps: 58.5 });
    expect(host.server.sent('session:end')).toEqual([{ sessionId: id, avgFps: 58.5, avgLatencyMs: 42, reason: 'Ended on the PC' }]);
    expect(host.controller.state.session).toBeNull();
    expect(engine.calls).toEqual([`start ${id}`, 'stop']);
  });

  it('never shares the desktop: a session without a game is refused', async () => {
    await start();
    const id = host.server.requestSession({ game: null });
    await becomes(id, 'rejected');
    expect(session(id).note).toMatch(/Only games can be played/);
    expect(host.system.launches).toEqual([]);
    expect(engine.calls).toEqual([]);
  });

  it('ends when the website ends it, without reporting that back', async () => {
    await start();
    const id = host.server.requestSession();
    await until(() => host.controller.state.session?.status === 'active', 'the session');
    host.server.endSession(id);
    await until(() => host.controller.state.session === null, 'the session to end');
    expect(host.server.sent('session:end')).toEqual([]);
    expect(engine.calls.at(-1)).toBe('stop');
  });

  it('asks the person at the PC when a rule says so', async () => {
    await start();
    const yes = host.server.requestSession({ needsApproval: true, game: host.server.game('steam', STEAM) });
    const asked = await question(host, 'session');
    expect(asked.message).toContain('Mafia');
    expect(host.system.launches).toEqual([]);
    await host.controller.run({ cmd: 'approve', id: asked.id });
    await becomes(yes, 'active');
    await host.controller.run({ cmd: 'end_session' });

    const no = host.server.requestSession({ needsApproval: true });
    await host.controller.run({ cmd: 'reject', id: (await question(host, 'session')).id });
    await becomes(no, 'rejected');
    expect(session(no).note).toBe('Refused on the PC');
    expect(host.system.launches).toHaveLength(1);
  });

  it('refuses when nobody answers in time', async () => {
    await start({ timings: { sessionRequestTimeoutMs: 50 } });
    const id = host.server.requestSession({ needsApproval: true });
    await becomes(id, 'rejected');
    expect(session(id).note).toMatch(/Nobody answered/);
    expect(host.controller.state.approvals).toEqual([]);
  });

  it('closes the question when the request is withdrawn', async () => {
    await start();
    const id = host.server.requestSession({ needsApproval: true });
    await question(host, 'session');
    host.server.endSession(id);
    await until(() => host.controller.state.approvals.length === 0, 'the question to close');
    expect(host.controller.state.session).toBeNull();
    expect(host.server.sent('session:reject')).toEqual([]);
    await becomes(host.server.requestSession(), 'active');
  });

  it('asks once before the website may start a program, and remembers the answer', async () => {
    await start();
    const game = host.server.game('exe', EXE);
    const first = host.server.requestSession({ game });
    const asked = await question(host, 'program');
    expect(asked).toMatchObject({ title: 'Allow the website to start this program?', detail: EXE });
    expect(host.system.launches).toEqual([]);
    await host.controller.run({ cmd: 'approve', id: asked.id });
    await becomes(first, 'active');
    expect(host.system.launches).toEqual([{ how: 'program', target: EXE, folder: 'C:\\Games\\Mafia' }]);
    await host.controller.run({ cmd: 'end_session' });

    await becomes(host.server.requestSession({ game }), 'active');
    await host.controller.run({ cmd: 'end_session' });
    expect(host.system.launches).toHaveLength(2);

    const [program] = host.controller.state.programs;
    expect(program).toMatchObject({ launch: 'exe', target: EXE });
    await host.controller.run({ cmd: 'forget_program', id: program.id });
    const again = host.server.requestSession({ game });
    await host.controller.run({ cmd: 'reject', id: (await question(host, 'program')).id });
    await becomes(again, 'rejected');
    expect(session(again).note).toMatch(/not allowed on the PC/);
    expect(host.system.launches).toHaveLength(2);
  });

  it('starts the program of a game with its options, after the same question', async () => {
    await start();
    const target = `start "" "${EXE}" -fullscreen`;
    const id = host.server.requestSession({ game: host.server.game('command', target) });
    const asked = await question(host, 'program');
    expect(asked.detail).toBe(target);
    await host.controller.run({ cmd: 'approve', id: asked.id });
    await becomes(id, 'active');
    expect(host.system.launches).toEqual([{ how: 'command', target }]);
  });

  it.each([
    ['exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', /starts only games/],
    ['exe', 'C:\\Windows\\System32\\notepad.exe', /starts only games/],
    ['exe', 'C:\\Games\\Tools\\powershell.exe', /tool of Windows/],
    ['exe', 'C:\\Games\\Linked\\game.exe', /starts only games/],
    ['command', '"C:\\Windows\\System32\\cmd.exe" /c calc', /tool of Windows/],
  ])('starts no other program, and does not even ask: %s %s', async (launch, target, reason) => {
    await start();
    host.system.links.set('C:\\Games\\Linked\\game.exe', 'C:\\Program Files\\Mozilla Firefox\\firefox.exe');
    // Not even when it was allowed with an older version of the app.
    host.store.allowProgram(launch as 'exe', target);
    const id = host.server.requestSession({ game: host.server.game(launch, target) });
    await becomes(id, 'rejected');
    expect(session(id).note).toMatch(reason);
    expect(host.system.launches).toEqual([]);
    expect(host.controller.state.approvals).toEqual([]);
  });

  it('opens an Epic link without asking', async () => {
    await start();
    const link = 'com.epicgames.launcher://apps/Fortnite?action=launch&silent=true';
    await becomes(host.server.requestSession({ game: host.server.game('epic', link) }), 'active');
    expect(host.system.launches).toEqual([{ how: 'link', target: link }]);
  });

  it.each([
    ['steam', 'https://evil.example'],
    ['steam', 'steam://run/1 -malware'],
    ['exe', '\\\\server\\share\\game.exe'],
    ['exe', 'C:\\Games\\..\\Windows\\x.exe'],
    ['epic', 'javascript:alert(1)'],
    ['command', 'one\ntwo'],
    ['command', 'start notepad'],
    ['command', `"${EXE}" & calc`],
    ['command', `"${EXE}" | more > C:\\x`],
    ['epic', 'C:\\Windows\\System32\\cmd.exe'],
    ['epic', 'C:\\Users\\me\\Desktop\\Fortnite.lnk'],
  ])('refuses the launch target %s %j', async (launch, target) => {
    await start();
    const id = host.server.requestSession({ game: host.server.game(launch, target) });
    await becomes(id, 'rejected');
    expect(session(id).note).toMatch(/not valid/);
    expect(host.system.launches).toEqual([]);
    expect(engine.calls).toEqual([]);
  });

  it('refuses when the file is missing or the game does not start, and stops the stream again', async () => {
    await start();
    host.system.missing = true;
    const missing = host.server.requestSession({ game: host.server.game('exe', EXE) });
    await becomes(missing, 'rejected');
    expect(session(missing).note).toMatch(/does not exist/);

    host.system.missing = false;
    host.system.fail = true;
    const steam = host.server.requestSession({ game: host.server.game('steam', STEAM) });
    await becomes(steam, 'rejected');
    expect(session(steam).note).toMatch(/Steam could not be opened/);
    expect(engine.calls).toEqual([`start ${steam}`, 'stop']);
    expect(host.controller.state.session).toBeNull();
  });

  it('refuses when the stream cannot start, before any game is started', async () => {
    await start();
    engine.fail = true;
    const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
    await becomes(id, 'rejected');
    expect(host.system.launches).toEqual([]);
  });

  it('refuses a second session, and any session in AI mode', async () => {
    await start();
    await becomes(host.server.requestSession(), 'active');
    const second = host.server.requestSession();
    await becomes(second, 'rejected');
    expect(session(second).note).toMatch(/already open/);

    await host.controller.run({ cmd: 'mode', mode: 'ai' });
    const third = host.server.requestSession();
    await becomes(third, 'rejected');
    expect(session(third).note).toMatch(/Play mode first/);
  });

  it('ends a session nobody uses', async () => {
    await start();
    const id = host.server.requestSession({ idleTimeoutMinutes: 0.002 });
    await until(() => host.controller.state.session?.status === 'active', 'the session');
    await sleep(200);
    expect(session(id).status).toBe('active');
    host.idle.seconds = 3600;
    await becomes(id, 'ended');
    expect(host.controller.state.activity[0].text).toMatch(/nobody used it/);
  });

  describe('with the windows of the PC', () => {
    let desktop: FakeDesktop;
    const FOLDER = 'C:\\Games\\Mafia';
    const play = async (options: Parameters<typeof startHost>[0] = {}) => {
      desktop = new FakeDesktop();
      await start({ desktop, gameFolder: async () => FOLDER, ...options });
      const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
      await becomes(id, 'active');
      return id;
    };
    const opensWindow = async () => {
      desktop.start(PROGRAM, 4, EXE);
      desktop.open(10, PROGRAM);
      await until(() => engine.pictures.at(-1)?.shown === 'game', 'the picture of the game');
    };

    it('gives the screen the size of the stream only while somebody plays, and ends with the game', async () => {
      const id = await play();
      expect(desktop.calls).toEqual(['size 1920x1080']);
      expect(engine.pictures).toMatchObject([{ shown: 'starting', window: null }]);
      await opensWindow();
      await until(() => desktop.calls.includes('fill 10'), 'the window to fill the screen');
      expect(engine.pictures.at(-1)!.window).toMatchObject({ handle: 10, pid: PROGRAM });
      expect(desktop.calls).not.toContain('size back');

      desktop.end(PROGRAM);
      await becomes(id, 'ended');
      expect(desktop.calls.at(-1)).toBe('size back');
      expect(host.server.sent('session:end')).toMatchObject([{ reason: 'The game was closed' }]);
    });

    it.each(['website', 'app'])('gives the screen its size back when the %s ends the session', async (side) => {
      const id = await play();
      await until(() => host.controller.state.session?.status === 'active', 'the session');
      if (side === 'website') host.server.endSession(id);
      else await host.controller.run({ cmd: 'end_session' });
      await until(() => desktop.calls.at(-1) === 'size back', 'the size of the screen');
    });

    describe('closes the game with its session', () => {
      const text = () => host.controller.state.activity.map((line) => line.text).join('\n');

      it.each(['website', 'app'])('when the %s ends it', async (side) => {
        const id = await play();
        await opensWindow();
        if (side === 'website') host.server.endSession(id);
        else await host.controller.run({ cmd: 'end_session' });
        await until(() => desktop.calls.includes('close 10'), 'the game to be asked');
        await until(() => /Closed Mafia/.test(text()), 'the note');
        expect(desktop.calls).not.toContain(`force ${PROGRAM}`);
      });

      it('by force when it does not close, and says that', async () => {
        const id = await play();
        await opensWindow();
        desktop.stubborn.add(PROGRAM);
        host.server.endSession(id);
        await until(() => /Mafia did not close by itself, so it was closed by force/.test(text()), 'the note');
        expect(desktop.programs).toHaveLength(1);
      });

      it('and says it when Windows does not allow that', async () => {
        const id = await play();
        await opensWindow();
        desktop.stubborn.add(PROGRAM);
        desktop.untouchable.add(PROGRAM);
        host.server.endSession(id);
        await until(() => /Mafia could not be closed/.test(text()), 'the note');
      });

      it('also when the connection stays away', async () => {
        await play();
        await opensWindow();
        await host.server.stop();
        await until(() => desktop.calls.includes('close 10'), 'the game to be asked');
      });

      it('and says it when the game was open before and stays open', async () => {
        desktop = new FakeDesktop();
        desktop.start(400, 4, EXE);
        desktop.open(9, 400);
        await start({ desktop, gameFolder: async () => FOLDER });
        const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
        await becomes(id, 'active');
        host.server.endSession(id);
        await until(() => /Mafia was already open before the session, so it stays open/.test(text()), 'the note');
        expect(desktop.calls).not.toContain('close 9');
      });

      it('tells the server at once, without waiting for the game', async () => {
        const id = await play();
        await opensWindow();
        desktop.stubborn.add(PROGRAM);
        await host.controller.run({ cmd: 'end_session' });
        expect(session(id).status).toBe('ended');
        expect(desktop.programs).toHaveLength(2);
      });

      it('also when it ends while the game is being started', async () => {
        desktop = new FakeDesktop();
        await start({ desktop, gameFolder: async () => FOLDER });
        let started = () => undefined as void;
        host.system.openExternal = () => new Promise<void>((done) => (started = done));
        const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
        await until(() => desktop.calls.includes('size 1920x1080'), 'the start');
        await sleep(20);
        host.server.endSession(id);
        await until(() => host.controller.state.session === null, 'the end');
        started();
        desktop.start(PROGRAM, 4, EXE);
        desktop.open(10, PROGRAM);
        await until(() => desktop.calls.includes('close 10'), 'the game to be closed');
      });

      it('before the next session starts its game', async () => {
        const first = await play();
        await opensWindow();
        desktop.stubborn.add(PROGRAM);
        host.server.endSession(first);
        await until(() => host.controller.state.session === null, 'the end');
        const launches = host.system.launches.length;
        const second = host.server.requestSession({ game: host.server.game('steam', STEAM) });
        await sleep(25);
        expect(host.system.launches).toHaveLength(launches);
        await becomes(second, 'active');
        expect(desktop.calls).toContain(`force ${PROGRAM}`);
      });

      it('before the PC is in AI mode, because both need the graphics card', async () => {
        await play();
        await opensWindow();
        desktop.stubborn.add(PROGRAM);
        await host.controller.run({ cmd: 'mode', mode: 'ai' });
        expect(desktop.programs).toHaveLength(1);
      });

      it('but not when somebody quits the app', async () => {
        await play();
        await opensWindow();
        await host.controller.stop();
        await sleep(50);
        expect(desktop.calls.filter((call) => /^(close|force)/.test(call))).toEqual([]);
      });
    });

    it('gives the screen its size back when the game does not start', async () => {
      desktop = new FakeDesktop();
      await start({ desktop, gameFolder: async () => FOLDER });
      host.system.fail = true;
      await becomes(host.server.requestSession({ game: host.server.game('steam', STEAM) }), 'rejected');
      expect(desktop.calls).toEqual(['size 1920x1080', 'size back']);
    });

    it('leaves the screen alone when the person at the PC wants that', async () => {
      await play({ prepare: ({ store }) => savePreferences(store, { ...DEFAULT_PREFERENCES, fitScreen: false }) });
      await opensWindow();
      await sleep(100);
      expect(desktop.calls).toEqual(['focus 10']);
    });

    it('refuses a game it cannot recognise, because it could not show only that game', async () => {
      desktop = new FakeDesktop();
      await start({ desktop, gameFolder: async () => null });
      const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
      await becomes(id, 'rejected');
      expect(session(id).note).toMatch(/folder of this game was not found/);
      expect(host.system.launches).toEqual([]);
      expect(desktop.calls).toEqual([]);
    });

    it('warns at the PC when there is little memory', async () => {
      desktop = new FakeDesktop();
      desktop.free = 2.8;
      await start({ desktop, gameFolder: async () => FOLDER });
      await becomes(host.server.requestSession({ game: host.server.game('steam', STEAM) }), 'active');
      expect(host.controller.state.activity.some(({ text }) => /Only 2\.8 GB of memory is free/.test(text))).toBe(true);
    });
  });

  it('refuses Pro mode, which would show the whole desktop', async () => {
    await start();
    const id = host.server.requestSession({ engine: 'pro' });
    await becomes(id, 'rejected');
    expect(session(id).note).toMatch(/Pro mode was removed/);
    expect(engine.calls).toEqual([]);
  });

  it('passes signals of the open session to the stream engine, and its answers to the server', async () => {
    await start();
    const id = host.server.requestSession();
    await becomes(id, 'active');
    const offer = { sessionId: id, sdp: 'v=0 offer' };
    host.server.host!.emit('rtc:offer', offer);
    host.server.host!.emit('rtc:ice', { sessionId: '11111111-1111-4111-8111-111111111111', candidate: {} });
    await until(() => engine.signals.length === 1, 'the offer');
    expect(engine.signals).toEqual([['rtc:offer', offer]]);

    const answered = new Promise((resolve) => host.server.host!.once('rtc:answer', resolve));
    engine.context.emit('rtc:answer', { sessionId: id, sdp: 'v=0 answer' });
    expect(await answered).toEqual({ sessionId: id, sdp: 'v=0 answer' });

    engine.context.endSession('the browser was closed');
    await becomes(id, 'ended');
  });

  it('leaves out averages the server would refuse', async () => {
    await start();
    engine.averages = { avgFps: NaN, avgLatencyMs: 99_999_999 };
    const id = host.server.requestSession();
    await becomes(id, 'active');
    await host.controller.run({ cmd: 'end_session' });
    expect(host.server.sent('session:end')).toEqual([{ sessionId: id, reason: 'Ended on the PC' }]);
  });

  it('goes on through a short break of the connection, and tells the server which session still runs', async () => {
    await start({ timings: { sessionGraceMs: 5_000 } });
    const id = host.server.requestSession();
    await until(() => host.controller.state.session?.status === 'active', 'the session');
    host.server.host!.disconnect(true);
    await until(() => host.events.some((e) => e.event === 'disconnected'), 'the break');
    await until(() => host.controller.state.server === 'connected', 'the connection');
    expect(host.controller.state.session?.sessionId).toBe(id);
    expect(host.server.sent('host:hello').at(-1)).toMatchObject({ sessionId: id });
    expect(engine.calls).toEqual([`start ${id}`]);
  });

  it('ends the session when the connection does not come back', async () => {
    await start({ timings: { retryDelaysMs: [60_000], sessionGraceMs: 50 } });
    const id = host.server.requestSession();
    await until(() => host.controller.state.session?.status === 'active', 'the session');
    host.server.host!.disconnect(true);
    await until(() => host.controller.state.session === null, 'the session to end');
    expect(engine.calls).toEqual([`start ${id}`, 'stop']);
  });
});

it('writes the length of a session like the mockup', () => {
  expect([duration(5_000), duration(65_000), duration(3_900_000)]).toEqual(['5s', '1m', '1h 05m']);
});
