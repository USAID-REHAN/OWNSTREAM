import { afterEach, describe, expect, it } from 'vitest';
import { HostController } from '../src/core/host-controller';
import { TestBrowser } from './helpers/browser';
import { sleep, useTool } from './helpers/fake-ollama';
import { question, RecordingSystem, startHost, TestHost, until } from './helpers/host';

describe('modes', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const state = () => host.controller.state;
  const modeEvents = () => host.server.sent('mode:changed').map((p) => (p as { mode: string }).mode);

  it('switches to streaming: stops the reply, closes the channels and frees the memory first', async () => {
    host = await startHost();
    const tab = await TestBrowser.open(host.server);
    host.ollama.script({ text: 'slow '.repeat(300), pieceDelayMs: 10 });
    const { requestId, conversationId } = await tab.ask('hi');
    await until(() => tab.chunks(requestId).length > 0, 'the first words');

    host.server.setMode('streaming');
    expect(await tab.answer(requestId)).toMatchObject({ type: 'error', message: 'The PC switched to streaming mode' });
    await until(() => host.server.mode === 'streaming', 'the server to know');
    expect(host.ollama.loaded.size).toBe(0);
    expect(host.ollama.generates).toContainEqual({ model: 'qwen2.5:3b', keep_alive: 0, stream: false });
    expect(state()).toMatchObject({ mode: 'streaming', switchingTo: null, browsers: [] });
    expect(host.store.messages(conversationId)).toEqual([]);
    expect(host.server.openChannels).toBe(0);
    tab.close();
  });

  it('does not answer a browser in streaming mode', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    const tab = await TestBrowser.connect(host.server);
    host.server.mode = 'ai';
    expect(await tab.hello(200)).toBe(false);
    expect(state().activity[0].text).toMatch(/Did not answer a browser/);
    tab.close();
  });

  it('fails the running task but leaves the waiting ones for later', async () => {
    host = await startHost();
    host.ollama.script(useTool('write_note', { path: 'a.md', content: 'x' }), useTool('list_files', {}), { text: 'ok' });
    const task = { instruction: 'x', workspaceFolder: host.workspace, tools: ['write_note' as const, 'list_files' as const] };
    const running = host.server.addTask(task);
    const waiting = host.server.addTask(task);
    await question(host, 'agent');

    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    await until(() => host.server.tasks.get(running)!.status === 'failed', 'the report');
    expect(host.server.tasks.get(running)!.summary).toBe('Stopped: the PC switched to streaming mode');
    expect(host.server.tasks.get(waiting)!.status).toBe('queued');
    expect(state().approvals).toEqual([]);

    await host.controller.run({ cmd: 'mode', mode: 'ai' });
    await until(() => host.server.tasks.get(waiting)!.status === 'done', 'the waiting task');
  });

  it('switches back to AI: ends the session first, then loads the model', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    const session = host.server.requestSession();
    await until(() => state().session?.status === 'active', 'the session');
    host.ollama.generates.length = 0;
    await host.controller.run({ cmd: 'mode', mode: 'ai' });
    expect(host.server.sessions.get(session)!.status).toBe('ended');
    const order = host.server.fromHost.map((m) => m.event).filter((e) => e === 'session:end' || e === 'mode:changed');
    expect(order).toEqual(['mode:changed', 'session:end', 'mode:changed']);
    await until(() => host.ollama.loaded.has('qwen2.5:3b'), 'the model to load');
  });

  it('runs switches one after another and ends in the last one asked for', async () => {
    host = await startHost();
    for (const mode of ['streaming', 'ai', 'streaming', 'ai', 'streaming'] as const) host.server.setMode(mode);
    await until(() => modeEvents().length === 5, 'all switches');
    expect(modeEvents()).toEqual(['streaming', 'ai', 'streaming', 'ai', 'streaming']);
    expect(state().mode).toBe('streaming');
  });

  it('still switches when Ollama is not running', async () => {
    host = await startHost();
    await host.ollama.stop();
    host.ollama.stop = async () => undefined;
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    expect(host.server.mode).toBe('streaming');
  });

  it('keeps the mode through a lost connection', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    host.server.host!.disconnect(true);
    await until(() => host.server.hellos === 2, 'the second hello');
    expect(host.server.sent('host:hello').at(-1)).toMatchObject({ mode: 'streaming' });
  });
});

describe('pause sharing', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const state = () => host.controller.state;

  it('ends chats and the agent task, tells the server, and stays away until Resume', async () => {
    host = await startHost();
    const tab = await TestBrowser.open(host.server);
    host.ollama.script(useTool('write_note', { path: 'a.md', content: 'x' }));
    const task = { instruction: 'x', workspaceFolder: host.workspace, tools: ['write_note' as const] };
    const running = host.server.addTask(task);
    const waiting = host.server.addTask(task);
    await question(host, 'agent');

    await host.controller.run({ cmd: 'pause' });
    expect(host.server.tasks.get(running)).toMatchObject({ status: 'failed', summary: 'Sharing was paused on the PC' });
    expect(host.server.tasks.get(waiting)!.status).toBe('queued');
    expect(state()).toMatchObject({ server: 'paused', browsers: [], approvals: [], agent: null });
    await until(() => host.server.host === null, 'the connection to close');
    await sleep(150);
    expect(host.server.hellos).toBe(1);

    await host.controller.run({ cmd: 'resume' });
    await until(() => state().server === 'connected', 'the connection');
    expect(host.server.sent('host:hello').at(-1)).toMatchObject({ mode: 'ai' });
    tab.close();
  });

  it('ends an open session with a report', async () => {
    host = await startHost();
    await host.controller.run({ cmd: 'mode', mode: 'streaming' });
    const session = host.server.requestSession();
    await until(() => state().session?.status === 'active', 'the session');
    await host.controller.run({ cmd: 'pause' });
    expect(host.server.sessions.get(session)!.status).toBe('ended');
    expect(state().session).toBeNull();
  });

  it('stays paused after a restart of the app', async () => {
    host = await startHost();
    await until(() => state().device.ownerName !== null, 'the name of the device');
    await host.controller.run({ cmd: 'pause' });
    await until(() => host.server.host === null, 'the connection to close');

    const restarted = new HostController({
      config: { serverUrl: host.server.url, ollamaUrl: host.ollama.url, defaultModel: 'qwen2.5:3b', dataDir: host.dataDir },
      hostName: 'Desk PC',
      hostOs: 'Windows 11',
      store: host.store,
      vault: host.vault,
      stats: { read: async () => ({ cpu: 0, gpu: null, ram: 0 }) },
      system: new RecordingSystem(),
      idleSeconds: () => 0,
    });
    await restarted.start();
    await sleep(100);
    expect(restarted.state).toMatchObject({ view: 'main', server: 'paused', device: { name: 'Gaming laptop at home' } });
    expect(host.server.hellos).toBe(1);
    await restarted.run({ cmd: 'resume' });
    await until(() => restarted.state.server === 'connected', 'the connection');
    await restarted.stop();
  });
});

describe('closing the app', () => {
  it('reports a running task and leaves nothing behind that still uses the store', async () => {
    let updates = 0;
    const host = await startHost({ onChange: () => updates++ });
    host.ollama.script({ hang: true });
    const task = host.server.addTask({ instruction: 'x', workspaceFolder: host.workspace, tools: ['list_files'] });
    await until(() => host.ollama.chats.length === 1, 'the model call');

    await host.controller.stop();
    const before = updates;
    // At once, as the app does it: an update that was already queued must not read the closed store.
    host.store.close();
    await sleep(50);
    expect(updates).toBe(before);
    expect(host.server.tasks.get(task)).toMatchObject({ status: 'failed', summary: 'Ownstream Host was closed on the PC' });
    expect(host.store.activity(5)).toEqual([]);
    await host.stop();
  });
});

describe('Ollama in the window', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const ollama = () => host.controller.state.ollama;

  it('shows whether it is installed, running and loaded', async () => {
    host = await startHost({ ollamaIsInstalled: () => true, timings: { ollamaCheckMs: 30 } });
    await until(() => ollama().state === 'ready', 'ready');
    expect(ollama().modelInstalled).toBe(true);
    host.ollama.loaded.add('qwen2.5:3b');
    await until(() => ollama().state === 'loaded', 'loaded');
    await host.ollama.stop();
    host.ollama.stop = async () => undefined;
    await until(() => ollama().state === 'not_running', 'not running');
  });

  it('downloads a missing model and shows the progress', async () => {
    const seen: (number | null | undefined)[] = [];
    host = await startHost({ prepare: ({ ollama: o }) => (o.installed = []), onChange: (s) => seen.push(s.ollama.download?.percent) });
    await until(() => ollama().state === 'ready', 'ready');
    expect(ollama().modelInstalled).toBe(false);
    await host.controller.run({ cmd: 'download_model' });
    await until(() => ollama().modelInstalled, 'the model');
    expect(ollama().download).toBeNull();
    expect(seen).toContain(50);
  });

  it('says not installed when there is no Ollama at all', async () => {
    host = await startHost({ ollamaIsInstalled: () => false, prepare: ({ ollama: o }) => void o });
    await host.ollama.stop();
    host.ollama.stop = async () => undefined;
    host.controller.wake();
    await until(() => ollama().state === 'not_installed', 'not installed');
  });
});
