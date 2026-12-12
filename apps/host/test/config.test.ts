import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config';
import { parseCommand } from '../src/core/host-state';
import { parseAgentRun, parseSessionRequest } from '../src/core/payloads';
import { percent, StatsReader } from '../src/core/stats';

const ID = '11111111-1111-4111-8111-111111111111';

describe('settings', () => {
  it('uses the deployed server when installed and the local one during development', () => {
    expect(loadConfig({}, { packaged: true, dataDir: 'x' })).toEqual({
      serverUrl: 'https://ownstream-server.onrender.com',
      ollamaUrl: 'http://127.0.0.1:11434',
      defaultModel: 'qwen2.5:3b',
      dataDir: 'x',
    });
    expect(loadConfig({}, { packaged: false, dataDir: 'x' }).serverUrl).toBe('http://localhost:3000');
    expect(loadConfig({ OWNSTREAM_DATA_DIR: 'y', OLLAMA_URL: 'http://localhost:5000/' }, { packaged: false, dataDir: 'x' })).toMatchObject({
      dataDir: 'y',
      ollamaUrl: 'http://localhost:5000',
    });
  });

  it('refuses an Ollama address outside this PC, because prompts are sent there in readable form', () => {
    for (const url of ['http://192.168.1.5:11434', 'https://ollama.example.com', 'http://127.0.0.1.evil.com', 'file:///c:/x']) {
      expect(() => loadConfig({ OLLAMA_URL: url }, { packaged: false, dataDir: 'x' }), url).toThrow(/OLLAMA_URL/);
    }
  });

  it('refuses to send the device token over plain http on the internet', () => {
    const load = (url: string) => loadConfig({ OWNSTREAM_SERVER_URL: url }, { packaged: true, dataDir: 'x' }).serverUrl;
    expect(() => load('http://example.com')).toThrow(/https/);
    expect(load('http://192.168.1.20:3000')).toBe('http://192.168.1.20:3000');
    expect(load('https://example.com/')).toBe('https://example.com');
  });
});

describe('messages from outside', () => {
  it('limits the steps and the time of an agent task, whatever the server asks for', () => {
    const run = { taskId: ID, title: 'T', instruction: 'I', tools: ['read_file', 'read_file'], workspaceFolder: 'D:\\Notes', maxSteps: 500, timeLimitSeconds: 9999 };
    expect(parseAgentRun(run)).toMatchObject({ maxSteps: 8, timeLimitSeconds: 300, tools: ['read_file'] });
    expect(parseAgentRun({ ...run, tools: ['shell'] })).toBeNull();
    expect(parseAgentRun({ ...run, taskId: '../x' })).toBeNull();
  });

  it('asks the person at the PC unless the server clearly says it is not needed', () => {
    const request = { sessionId: ID, engine: 'builtin', game: null, profile: null, idleTimeoutMinutes: null };
    expect(parseSessionRequest(request)?.needsApproval).toBe(true);
    expect(parseSessionRequest({ ...request, needsApproval: false })?.needsApproval).toBe(false);
    expect(parseSessionRequest({ ...request, game: { id: ID, title: 'x', launch: 'python', launchTarget: 'y' } })).toBeNull();
  });

  it('only accepts known commands from the window', () => {
    expect(parseCommand({ cmd: 'mode', mode: 'ai', extra: 1 })).toEqual({ cmd: 'mode', mode: 'ai' });
    expect(parseCommand({ cmd: 'approve', id: ID })).toEqual({ cmd: 'approve', id: ID });
    for (const bad of [null, 'pause', { cmd: 'mode', mode: 'x' }, { cmd: 'approve' }, { cmd: 'run', file: 'x' }, { cmd: 'forget_program', id: '1' }]) {
      expect(parseCommand(bad)).toBeNull();
    }
  });
});

describe('heartbeat numbers', () => {
  it('stay between 0 and 100', () => {
    expect([percent(-3), percent(50.123), percent(130), percent(NaN)]).toEqual([0, 50.1, 100, 0]);
  });

  it('read this PC without waiting for the graphics card, and survive a card that gives an error', async () => {
    let answer: (value: number | null) => void = () => undefined;
    const slow = new StatsReader(() => new Promise((done) => (answer = done)));
    const first = await slow.read();
    expect(first.gpu).toBeNull();
    expect(first.ram).toBeGreaterThan(0);
    expect(first.cpu).toBeGreaterThanOrEqual(0);
    answer(61);
    await new Promise((r) => setTimeout(r, 5));
    expect((await slow.read()).gpu).toBe(61);

    const broken = new StatsReader(() => Promise.reject(new Error('no card')));
    await broken.read();
    expect((await broken.read()).gpu).toBeNull();
  });
});
