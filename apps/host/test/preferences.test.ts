import { afterEach, describe, expect, it } from 'vitest';
import { parseCommand } from '../src/core/host-state';
import { DEFAULT_PREFERENCES, Preferences, readPreferences, savePreferences } from '../src/core/preferences';
import { SqliteStore } from '../src/core/store';
import { question, startHost, TestHost, until } from './helpers/host';

const STEAM = 'steam://rungameid/1259420';

describe('reading and saving the settings', () => {
  it('accepts known settings with a value that fits', () => {
    expect(parseCommand({ cmd: 'set', preferences: { theme: 'violet', idleMinutes: 30 } })).toEqual({ cmd: 'set', preferences: { theme: 'violet', idleMinutes: 30 } });
    expect(parseCommand({ cmd: 'set', preferences: { theme: 'pink' } })).toBeNull();
    expect(parseCommand({ cmd: 'set', preferences: { model: 'x; rm -rf' } })).toBeNull();
    expect(parseCommand({ cmd: 'set', preferences: { gameFolders: ['..\\Windows'] } })).toBeNull();
    expect(parseCommand({ cmd: 'set', preferences: { constructor: 1 } })).toBeNull();
    expect(parseCommand({ cmd: 'set', preferences: {} })).toBeNull();
  });

  it('keeps the good settings when one is damaged', () => {
    const store = new SqliteStore(':memory:');
    expect(readPreferences(store)).toEqual(DEFAULT_PREFERENCES);
    store.setSetting('preferences', '{"theme":"emerald","startMode":"golf"}');
    expect(readPreferences(store)).toEqual({ ...DEFAULT_PREFERENCES, theme: 'emerald' });
    store.setSetting('preferences', 'broken');
    expect(readPreferences(store)).toEqual(DEFAULT_PREFERENCES);
    store.close();
  });
});

describe('what the settings do', () => {
  let host: TestHost;
  afterEach(() => host.stop());
  const withPreferences = (change: Partial<Preferences>) =>
    startHost({ prepare: ({ store }) => savePreferences(store, { ...DEFAULT_PREFERENCES, ...change }) });
  const status = (id: string) => host.server.sessions.get(id)?.status;

  it('asks about every session when the person at the PC wants that', async () => {
    host = await withPreferences({ askEverySession: true, startMode: 'streaming' });
    const id = host.server.requestSession({ game: host.server.game('steam', STEAM) });
    const asked = await question(host, 'session');
    expect(host.system.launches).toEqual([]);
    await host.controller.run({ cmd: 'approve', id: asked.id });
    await until(() => status(id) === 'active', 'the session to start');
  });

  it('starts in the mode that was used last', async () => {
    host = await withPreferences({ startMode: 'last', lastMode: 'streaming' });
    expect(host.controller.state.mode).toBe('streaming');
    await host.controller.run({ cmd: 'mode', mode: 'ai' });
    expect(readPreferences(host.store).lastMode).toBe('ai');
  });

  it('refuses agent tasks when they are turned off', async () => {
    host = await withPreferences({ agent: false });
    const id = host.server.addTask({ instruction: 'List my files', workspaceFolder: host.workspace });
    await until(() => host.server.tasks.get(id)?.status === 'failed', 'the task to be refused');
    expect(host.server.tasks.get(id)?.summary).toBe('Agent tasks are turned off on the PC');
  });

  it('uses the chosen model and goes back to the suggested one', async () => {
    host = await withPreferences({});
    await host.controller.run({ cmd: 'set', preferences: { model: 'llama3.2:3b' } });
    expect(host.controller.state.ollama.model).toBe('llama3.2:3b');
    await host.controller.run({ cmd: 'set', preferences: { model: null } });
    expect(host.controller.state.ollama.model).toBe('qwen2.5:3b');
  });

  it('does not load the model after a game when that is turned off', async () => {
    host = await withPreferences({ preloadModel: false, startMode: 'streaming' });
    await host.controller.run({ cmd: 'mode', mode: 'ai' });
    await until(() => host.controller.state.mode === 'ai', 'AI mode');
    await new Promise((r) => setTimeout(r, 100));
    expect(host.ollama.generates).toEqual([]);
  });

  it('empties the activity log', async () => {
    host = await withPreferences({});
    expect(host.controller.state.activity.length).toBeGreaterThan(0);
    await host.controller.run({ cmd: 'clear_activity' });
    expect(host.controller.state.activity).toEqual([]);
    expect(host.store.activity(10)).toEqual([]);
  });
});
