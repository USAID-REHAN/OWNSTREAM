import { afterEach, describe, expect, it } from 'vitest';
import { duration } from '../src/core/sessions';
import type { StreamEngine, StreamEngineContext } from '../src/core/stream-engine';
import { sleep } from './helpers/fake-ollama';
import { question, startHost, TestHost, until } from './helpers/host';

const STEAM = 'steam://rungameid/1259420';
const EXE = 'C:\\Games\\Mafia\\game.exe';

/** Writes down what the app asks of the streaming module. */
class TestEngine implements StreamEngine {
  readonly calls: string[] = [];
  readonly signals: unknown[] = [];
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
    expect(host.server.sent('session:end')).toEqual([{ sessionId: id, avgFps: 58.5, avgLatencyMs: 42 }]);
    expect(host.controller.state.session).toBeNull();
    expect(engine.calls).toEqual([`start ${id}`, 'stop']);
  });

  it('shares the desktop when there is no game', async () => {
    await start();
    const id = host.server.requestSession();
    await becomes(id, 'active');
    expect(host.system.launches).toEqual([]);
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

  it.each([
    ['command', 'start notepad'],
    ['epic', 'C:\\Windows\\System32\\cmd.exe'],
    ['epic', 'C:\\Users\\me\\Desktop\\Fortnite.lnk'],
  ])('asks before a %s target that starts a file or command: %s', async (launch, target) => {
    await start();
    const id = host.server.requestSession({ game: host.server.game(launch, target) });
    const asked = await question(host, 'program');
    expect(asked.detail).toBe(target);
    await host.controller.run({ cmd: 'approve', id: asked.id });
    await becomes(id, 'active');
    expect(host.system.launches).toEqual([{ how: launch === 'command' ? 'command' : 'shortcut', target }]);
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
    expect(session(third).note).toMatch(/streaming mode first/);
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

  it('ends with the game when it was started directly, but not when only a launcher closed', async () => {
    await start({ prepare: ({ store }) => store.allowProgram('exe', EXE), timings: { minRunMs: 800 } });
    const launcher = host.server.requestSession({ game: host.server.game('exe', EXE) });
    await becomes(launcher, 'active');
    host.system.exits[0](0);
    await sleep(100);
    expect(session(launcher).status).toBe('active');
    await host.controller.run({ cmd: 'end_session' });

    const game = host.server.requestSession({ game: host.server.game('exe', EXE) });
    await becomes(game, 'active');
    await sleep(900);
    host.system.exits[1](0);
    await becomes(game, 'ended');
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
    expect(host.server.sent('session:end')).toEqual([{ sessionId: id }]);
  });

  it('ends the session here when the connection is lost', async () => {
    await start();
    const id = host.server.requestSession();
    await until(() => host.controller.state.session?.status === 'active', 'the session');
    host.server.host!.disconnect(true);
    await until(() => host.controller.state.session === null, 'the session to end');
    expect(engine.calls).toEqual([`start ${id}`, 'stop']);
    await until(() => host.controller.state.server === 'connected', 'the connection');
    await becomes(host.server.requestSession(), 'active');
  });
});

it('writes the length of a session like the mockup', () => {
  expect([duration(5_000), duration(65_000), duration(3_900_000)]).toEqual(['5s', '1m', '1h 05m']);
});
