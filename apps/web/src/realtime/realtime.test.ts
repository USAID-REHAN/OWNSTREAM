import { AgentLogLine, ChatRequest, RealtimeEvent } from '@ownstream/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { HostClient } from './host-client';
import { RealtimeClient, TokenSource } from './realtime-client';
import { SecureLink } from './secure-link';

const CONVERSATION = '33333333-3333-4333-8333-333333333333';
const TASK = '44444444-4444-4444-8444-444444444444';
const QUESTION = { conversationId: CONVERSATION, text: 'What is my secret plan?', model: 'qwen2.5:3b', persona: null, creativity: 0.7 };

let pc: FakePc;
let client: RealtimeClient;
let link: SecureLink;
let host: HostClient;
const tokens: TokenSource = { current: async () => 'good-token', refresh: async () => 'fresh-token' };

const connected = () => vi.waitFor(() => expect(client.live.get().connection).toBe('connected'));

beforeEach(async () => {
  pc = new FakePc();
  client = new RealtimeClient(tokens, '', pc.asSocket());
  link = new SecureLink(client, pc.hostId);
  host = new HostClient(link);
  client.start();
  await connected();
});

afterEach(() => {
  vi.useRealTimers();
  client.stop();
});

/** The PC writes the reply in two pieces. */
const answerInTwoPieces = async (request: ChatRequest) => {
  if (request.type !== 'ask') return;
  const { requestId } = request;
  await pc.reply(RealtimeEvent.ChatChunk, { type: 'text', requestId, seq: 0, text: 'Your plan ' });
  await pc.reply(RealtimeEvent.ChatChunk, { type: 'text', requestId, seq: 1, text: 'is safe.' });
  await pc.reply(RealtimeEvent.ChatDone, {
    type: 'reply',
    requestId,
    chunks: 2,
    message: { id: 'm1', at: '2026-12-12T10:00:00Z', model: request.model },
    stopped: false,
    tokensPerSecond: 30,
  });
};

describe('RealtimeClient', () => {
  it('knows which PCs are online and follows their mode and readings', () => {
    expect(client.live.get().hosts[pc.hostId]).toMatchObject({ mode: 'ai', cpu: null });

    pc.push(RealtimeEvent.HostHeartbeat, { hostId: pc.hostId, cpu: 12, gpu: null, ram: 40, mode: 'ai' });
    expect(client.live.get().hosts[pc.hostId]).toEqual({ mode: 'ai', cpu: 12, gpu: null, ram: 40, full: [] });

    pc.push(RealtimeEvent.HostOffline, { hostId: pc.hostId });
    expect(client.live.get().hosts).toEqual({});
  });

  it('gets a new token and tries again when the old one is refused', async () => {
    client.stop();
    const other = new FakePc();
    other.goodToken = 'fresh-token';
    client = new RealtimeClient(tokens, '', other.asSocket());
    client.start();

    await connected();
    expect(other.tokens).toEqual(['good-token', 'fresh-token']);
  });

  it('resolves a mode change only after the PC has switched', async () => {
    const change = client.setMode(pc.hostId, 'streaming');
    expect(client.live.get().hosts[pc.hostId].mode).toBe('ai');
    await change;
    expect(client.live.get().hosts[pc.hostId].mode).toBe('streaming');
  });

  it('stops waiting for a mode change when the PC goes offline', async () => {
    const change = client.setMode(pc.hostId, 'streaming');
    pc.push(RealtimeEvent.HostOffline, { hostId: pc.hostId });
    await expect(change).rejects.toThrow('went offline');
  });

  it('connects again after the server closed the connection', async () => {
    vi.useFakeTimers();
    pc.drop('io server disconnect');
    expect(client.live.get()).toEqual({ connection: 'connecting', hosts: {} });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(client.live.get().connection).toBe('connected');
  });
});

describe('SecureLink', () => {
  it('shows the same safety code as the PC', async () => {
    await link.ensureOpen();
    expect(link.state.get()).toEqual({ status: 'open', safetyCode: pc.hostSafetyCode });
    expect(pc.hostSafetyCode).toMatch(/^\d{6}$/);
  });

  it('opens one channel even when two pages ask at the same time', async () => {
    await Promise.all([link.ensureOpen(), link.ensureOpen()]);
    expect(pc.channelsOpened).toBe(1);
  });

  it('opens a new channel when the server no longer knows the old one', async () => {
    pc.onRequest = answerInTwoPieces;
    await link.ensureOpen();
    pc.forgetChannel();

    await host.ask(QUESTION, () => undefined).done;
    expect(pc.channelsOpened).toBe(2);
  });

  it('closes when the PC leaves AI mode, and says why it cannot open again', async () => {
    await link.ensureOpen();
    await client.setMode(pc.hostId, 'streaming');
    expect(link.state.get().status).toBe('closed');
    await expect(link.ensureOpen()).rejects.toThrow('Switch the host to AI mode first');
  });
});

describe('HostClient', () => {
  it('streams a reply piece by piece', async () => {
    pc.onRequest = answerInTwoPieces;
    const pieces: string[] = [];
    const done = await host.ask(QUESTION, (text) => pieces.push(text)).done;

    expect(pieces).toEqual(['Your plan ', 'is safe.']);
    expect(done).toMatchObject({ complete: true, stopped: false, tokensPerSecond: 30 });
  });

  it('never sends readable text to the server (T21)', async () => {
    pc.onRequest = answerInTwoPieces;
    await host.ask(QUESTION, () => undefined).done;

    const relayed = pc.sent.filter(({ event }) => event === RealtimeEvent.ChatMsg);
    expect(relayed).toHaveLength(1);
    expect(Object.keys(relayed[0].payload as object).sort()).toEqual(['channelId', 'ct', 'iv']);
    const everything = JSON.stringify(pc.sent);
    expect(everything).not.toContain('secret plan');
    expect(everything).not.toContain(CONVERSATION);
  });

  it('notices when a piece of the reply was lost', async () => {
    pc.onRequest = async (request) => {
      if (request.type !== 'ask') return;
      await pc.reply(RealtimeEvent.ChatChunk, { type: 'text', requestId: request.requestId, seq: 1, text: 'is safe.' });
      await pc.reply(RealtimeEvent.ChatDone, { type: 'reply', requestId: request.requestId, chunks: 2, message: { id: 'm', at: '', model: 'x' }, stopped: false, tokensPerSecond: null });
    };
    expect((await host.ask(QUESTION, () => undefined).done).complete).toBe(false);
  });

  it('ignores a message that was changed on the way (T22)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pieces: string[] = [];
    pc.onRequest = async (request) => {
      if (request.type !== 'ask') return;
      const push = pc.push.bind(pc);
      pc.push = (event, payload) => {
        pc.push = push;
        const message = payload as { ct: string };
        push(event, { ...message, ct: (message.ct[0] === 'A' ? 'B' : 'A') + message.ct.slice(1) });
      };
      await answerInTwoPieces(request);
    };
    const done = await host.ask(QUESTION, (text) => pieces.push(text)).done;

    expect(pieces).toEqual(['is safe.']);
    expect(done.complete).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('shows the error of the PC, also when it could not read the question', async () => {
    pc.onRequest = (request) => pc.reply(RealtimeEvent.ChatError, { type: 'error', requestId: request.requestId, message: 'Ollama is not running on the PC' });
    await expect(host.ask(QUESTION, () => undefined).done).rejects.toThrow('Ollama is not running on the PC');

    pc.onRequest = () => pc.reply(RealtimeEvent.ChatError, { type: 'error', requestId: null, message: 'A message could not be read and was ignored' });
    await expect(host.ask(QUESTION, () => undefined).done).rejects.toThrow('could not be read');
  });

  it('gives up the question when the connection is lost', async () => {
    await link.ensureOpen();
    const { done } = host.ask(QUESTION, () => undefined);
    const failed = expect(done).rejects.toThrow('The connection to your PC was lost');
    await vi.waitFor(() => expect(pc.sent.at(-1)?.event).toBe(RealtimeEvent.ChatMsg));
    pc.drop('transport close');
    await failed;
  });

  it('reads saved messages and a task log from the PC', async () => {
    const messages = [{ id: 'a', role: 'user', text: 'Hi', at: '2026-12-12T10:00:00Z' }];
    pc.onRequest = async ({ requestId }) => {
      await pc.reply(RealtimeEvent.ChatChunk, { type: 'history', requestId, seq: 0, messages });
      await pc.reply(RealtimeEvent.ChatDone, { type: 'history', requestId, chunks: 1 });
    };
    expect(await host.history(CONVERSATION)).toEqual(messages);

    const line: AgentLogLine = { taskId: TASK, seq: 0, at: '2026-12-12T10:00:00Z', kind: 'info', text: 'Started' };
    const live: AgentLogLine[] = [];
    host.onTaskLine((l) => live.push(l));
    pc.onLogRequest = async ({ requestId }) => {
      await pc.reply(RealtimeEvent.AgentStep, { type: 'line', line, requestId });
      await pc.reply(RealtimeEvent.AgentStep, { type: 'line', line: { ...line, seq: 1 } });
      await pc.reply(RealtimeEvent.AgentStep, { type: 'log_end', taskId: TASK, requestId, lines: 1 });
    };
    expect(await host.taskLog(TASK)).toEqual([line]);
    expect(live.map((l) => l.seq)).toEqual([1]);
  });
});
