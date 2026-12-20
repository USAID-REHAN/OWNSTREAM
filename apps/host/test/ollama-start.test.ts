import { describe, expect, it } from 'vitest';
import type { OllamaClient } from '../src/core/ollama';
import type { OllamaProgram, RunningOllama } from '../src/core/ollama-program';
import { OllamaService } from '../src/core/ollama-service';

/** Answers only while "running" is true, like Ollama on port 11434. */
function fakeOllama() {
  const state = { running: false };
  const client = {
    models: async () => {
      if (!state.running) throw new Error('connect ECONNREFUSED');
      return ['qwen2.5:3b'];
    },
    loaded: async () => [],
    unload: async () => undefined,
    load: async () => undefined,
  } as unknown as OllamaClient;
  return { state, client };
}

function fakeProgram(state: { running: boolean }, options: { installed?: boolean; dies?: boolean } = {}) {
  const starts: string[] = [];
  let stops = 0;
  const program: OllamaProgram = {
    find: () => (options.installed === false ? null : 'D:\\Ollama\\App\\ollama.exe'),
    start(path, url): RunningOllama {
      starts.push(`${path} ${url}`);
      let end = () => undefined as void;
      const exited = new Promise<void>((resolve) => (end = resolve));
      if (options.dies) end();
      else setTimeout(() => (state.running = true), 20);
      return {
        exited,
        stop() {
          stops += 1;
          state.running = false;
          end();
        },
      };
    },
  };
  return { program, starts, stops: () => stops };
}

const timing = { waitMs: 1_000, pollMs: 10, retryMs: 60_000 };

function service(client: OllamaClient, program: OllamaProgram) {
  const log: string[] = [];
  const ollama = new OllamaService(client, 'qwen2.5:3b', { onChange: () => undefined, log: (text) => log.push(text) }, program, 'http://127.0.0.1:11434', timing);
  return { ollama, log };
}

describe('Ollama starts by itself in AI mode', () => {
  it('starts Ollama once when it is installed but not running, and waits until it answers', async () => {
    const { state, client } = fakeOllama();
    const { program, starts } = fakeProgram(state);
    const { ollama, log } = service(client, program);
    await ollama.want(true);
    expect(starts).toEqual(['D:\\Ollama\\App\\ollama.exe http://127.0.0.1:11434']);
    expect(ollama.view).toMatchObject({ state: 'ready', modelInstalled: true });
    expect(log).toContain('Started Ollama for AI mode');
    await ollama.refresh();
    expect(starts).toHaveLength(1);
  });

  it('ends the Ollama it started when the PC switches to Play mode, and when the app closes', async () => {
    const { state, client } = fakeOllama();
    const fake = fakeProgram(state);
    const { ollama, log } = service(client, fake.program);
    await ollama.want(true);
    await ollama.want(false);
    expect(fake.stops()).toBe(1);
    expect(log).toContain('Ended Ollama, so the game has its memory');
    await ollama.refresh();
    expect(fake.starts).toHaveLength(1);
    expect(ollama.view.state).toBe('not_running');
    ollama.stop();
    expect(fake.stops()).toBe(1);
  });

  it('leaves alone an Ollama that somebody else started', async () => {
    const { state, client } = fakeOllama();
    state.running = true;
    const fake = fakeProgram(state);
    const { ollama } = service(client, fake.program);
    await ollama.want(true);
    await ollama.want(false);
    expect(fake.starts).toEqual([]);
    expect(fake.stops()).toBe(0);
    expect(state.running).toBe(true);
  });

  it('starts nothing in Play mode, or when Ollama is not installed', async () => {
    const { state, client } = fakeOllama();
    const notWanted = fakeProgram(state);
    await service(client, notWanted.program).ollama.refresh();
    expect(notWanted.starts).toEqual([]);

    const missing = fakeProgram(state, { installed: false });
    const { ollama } = service(client, missing.program);
    await ollama.want(true);
    expect(missing.starts).toEqual([]);
    expect(ollama.view.state).toBe('not_installed');
  });

  it('says so when Ollama ends at once, and does not start it again every few seconds', async () => {
    const { state, client } = fakeOllama();
    const fake = fakeProgram(state, { dies: true });
    const { ollama, log } = service(client, fake.program);
    await ollama.want(true);
    expect(log.at(-1)).toMatch(/Ollama ended right after it was started/);
    await ollama.refresh();
    await ollama.want(true);
    expect(fake.starts).toHaveLength(1);
    expect(ollama.view.state).toBe('not_running');
  });
});
