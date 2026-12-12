import type { ChatRequest, StoredChatMessage } from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildMessages, estimateTokens, splitHistory } from '../src/core/chat';
import { TestBrowser } from './helpers/browser';
import { sleep } from './helpers/fake-ollama';
import { startHost, TestHost, until } from './helpers/host';

const SECRET = 'Explain my private plan PURPLE-ELEPHANT';
const REPLY = 'The plan is GOLDEN-TIGER. یہ ایک جواب ہے، und das ist schön ✓.';

describe('encrypted chat', () => {
  let host: TestHost;
  let tab: TestBrowser;

  beforeEach(async () => {
    host = await startHost();
    tab = await TestBrowser.open(host.server);
  });
  afterEach(async () => {
    tab.close();
    await host.stop();
  });

  it('shows the same safety code on both sides', () => {
    expect(tab.safetyCode).toMatch(/^\d{6}$/);
    expect(host.controller.state.browsers).toMatchObject([{ safetyCode: tab.safetyCode }]);
  });

  it('streams a reply, saves both messages and sends nothing readable', async () => {
    host.ollama.script({ text: REPLY, pieceDelayMs: 10 });
    const { requestId, conversationId } = await tab.ask(SECRET, undefined, {
      persona: { name: 'Study helper', systemPrompt: 'You are a patient tutor. SILVER-FOX' },
      creativity: 0.4,
    });
    const done = await tab.answer(requestId);

    const chunks = tab.chunks(requestId);
    expect(tab.textOf(requestId)).toBe(REPLY);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.seq)).toEqual(chunks.map((_, i) => i));
    expect(done).toMatchObject({ type: 'reply', chunks: chunks.length, stopped: false, tokensPerSecond: 20, message: { model: 'qwen2.5:3b' } });

    expect(host.ollama.chats[0]).toMatchObject({
      model: 'qwen2.5:3b',
      stream: true,
      options: { temperature: 0.4, num_ctx: 4096 },
      messages: [
        { role: 'system', content: 'You are a patient tutor. SILVER-FOX' },
        { role: 'user', content: SECRET },
      ],
    });
    expect(host.store.messages(conversationId)).toMatchObject([
      { role: 'user', text: SECRET },
      { role: 'assistant', text: REPLY, model: 'qwen2.5:3b' },
    ]);

    // Everything the server saw, the activity log and the events hold only ciphertext and plain facts.
    const seen = JSON.stringify([host.server.fromHost, host.events, host.controller.state]);
    for (const word of ['PURPLE', 'GOLDEN', 'SILVER', 'private', 'patient']) expect(seen).not.toContain(word);
    for (const payload of host.server.sent('chat:chunk')) expect(Object.keys(payload as object).sort()).toEqual(['channelId', 'ct', 'iv']);
  });

  it('remembers the conversation and gives its history back in a new tab', async () => {
    host.ollama.script({ text: 'First answer' }, { text: 'Second answer' });
    const { requestId, conversationId } = await tab.ask('First question');
    await tab.answer(requestId);
    await tab.answer((await tab.ask('Second question', conversationId)).requestId);
    expect(host.ollama.chats[1].messages.map((m) => m.content).slice(1)).toEqual(['First question', 'First answer', 'Second question']);

    const other = await TestBrowser.open(host.server);
    await other.send('chat:msg', { type: 'history', requestId: 'h-1', conversationId } satisfies ChatRequest);
    expect(await other.answer('h-1')).toEqual({ type: 'history', requestId: 'h-1', chunks: 1 });
    const [chunk] = other.chunks('h-1');
    expect(chunk.type === 'history' && chunk.messages.map((m) => m.text)).toEqual(['First question', 'First answer', 'Second question', 'Second answer']);

    await other.send('chat:msg', { type: 'history', requestId: 'h-2', conversationId: randomUUID() });
    expect(await other.answer('h-2')).toEqual({ type: 'history', requestId: 'h-2', chunks: 0 });
    expect(host.controller.state.browsers).toHaveLength(2);
    other.close();
  });

  it('splits a long history into messages the server accepts', async () => {
    const conversationId = randomUUID();
    const at = new Date().toISOString();
    const big = '"ص\n'.repeat(6_000);
    for (let i = 0; i < 12; i++) host.store.saveExchange(conversationId, { id: `q${i}`, role: 'user', text: `q${i}`, at }, { id: `a${i}`, role: 'assistant', text: big, at, model: 'm' });
    await tab.send('chat:msg', { type: 'history', requestId: 'h', conversationId });
    const done = await tab.answer('h');
    const messages = tab.chunks('h').flatMap((c) => (c.type === 'history' ? c.messages : []));
    expect(done).toMatchObject({ type: 'history', chunks: tab.chunks('h').length });
    expect(messages.map((m) => m.id)).toEqual(Array.from({ length: 12 }, (_, i) => [`q${i}`, `a${i}`]).flat());
    expect(messages[1].text).toBe(big);
  });

  it('stops on request, keeps the text so far and marks it stopped', async () => {
    host.ollama.script({ text: 'word '.repeat(400), pieceDelayMs: 5 });
    const { requestId, conversationId } = await tab.ask('Write a lot');
    await until(() => tab.chunks(requestId).length >= 2, 'the first words');
    await tab.send('chat:msg', { type: 'stop', requestId });
    expect(await tab.answer(requestId)).toMatchObject({ type: 'reply', stopped: true });
    const [, saved] = host.store.messages(conversationId);
    expect(saved.text).toBe(tab.textOf(requestId));
    expect(saved.text.length).toBeLessThan(2_000);
    await until(() => host.ollama.aborted === 1, 'Ollama to be told');
    // The tab can ask again at once.
    host.ollama.script({ text: 'ok' });
    expect(await tab.answer((await tab.ask('Again')).requestId)).toMatchObject({ type: 'reply', stopped: false });
  });

  it('refuses a second question while the first one is being answered', async () => {
    host.ollama.script({ text: 'slow '.repeat(60), pieceDelayMs: 10 });
    const first = await tab.ask('One');
    await until(() => tab.chunks(first.requestId).length >= 1, 'the first words');
    const second = await tab.ask('Two');
    expect(await tab.answer(second.requestId)).toMatchObject({ type: 'error', message: expect.stringMatching(/still answering/) });
    expect(await tab.answer(first.requestId)).toMatchObject({ type: 'reply', stopped: false });
  });

  it('refuses a message with one changed byte and does not answer it (T22)', async () => {
    const payload = await tab.sealed({ type: 'ask', requestId: 'r', conversationId: randomUUID(), text: 'hi', model: 'qwen2.5:3b', persona: null, creativity: 0 });
    const bytes = Buffer.from(payload.ct, 'base64');
    bytes[5] ^= 1;
    tab.socket.emit('chat:msg', { ...payload, ct: bytes.toString('base64') });
    await until(() => tab.received.length > 0, 'the error');
    expect(tab.received).toEqual([{ event: 'chat:error', data: { type: 'error', requestId: null, message: 'A message could not be read and was ignored' } }]);
    expect(host.ollama.chats).toHaveLength(0);
  });

  it('ignores an old message that is sent a second time', async () => {
    const payload = await tab.sealed({ type: 'ask', requestId: 'once', conversationId: randomUUID(), text: 'hi', model: 'qwen2.5:3b', persona: null, creativity: 0 });
    tab.socket.emit('chat:msg', payload);
    await tab.answer('once');
    tab.socket.emit('chat:msg', payload);
    await sleep(80);
    expect(host.ollama.chats).toHaveLength(1);
  });

  it('answers a request it does not understand with a clear error', async () => {
    await tab.send('chat:msg', { type: 'ask', requestId: 'bad', text: 'no conversation' });
    expect(await tab.answer('bad')).toMatchObject({ type: 'error', message: expect.stringMatching(/did not understand/) });
  });

  it('lists the installed models', async () => {
    await tab.send('chat:msg', { type: 'models', requestId: 'm' });
    expect(await tab.answer('m')).toEqual({ type: 'models', requestId: 'm', chunks: 0, models: ['qwen2.5:3b', 'llama3.2:1b'] });
  });

  it('says which model is missing and how to get it', async () => {
    const { requestId, conversationId } = await tab.ask('hi', undefined, { model: 'mistral:7b' });
    expect(await tab.answer(requestId)).toMatchObject({ type: 'error', message: expect.stringMatching(/mistral:7b is not installed.*ollama pull mistral:7b/) });
    expect(host.store.messages(conversationId)).toEqual([]);
  });

  it('explains when there is not enough memory, and when Ollama breaks off', async () => {
    host.ollama.script({ error: 'model requires more system memory (5.6 GiB) than is available (3.1 GiB)' }, { text: 'some text that breaks', failAfter: 2 });
    expect(await tab.answer((await tab.ask('a')).requestId)).toMatchObject({ type: 'error', message: expect.stringMatching(/enough free memory/) });
    const broken = await tab.ask('b');
    expect(await tab.answer(broken.requestId)).toMatchObject({ type: 'error', message: expect.stringMatching(/llama runner process has terminated/) });
    expect(host.store.messages(broken.conversationId)).toEqual([]);
  });

  it('says so when Ollama is not running', async () => {
    await host.ollama.stop();
    expect(await tab.answer((await tab.ask('hi')).requestId)).toMatchObject({ type: 'error', message: expect.stringMatching(/not running/) });
    host.ollama.stop = async () => undefined;
  });

  it('deletes a conversation when the website does, also while its reply is being written', async () => {
    host.ollama.script({ text: 'ok' }, { text: 'slow '.repeat(60), pieceDelayMs: 10 });
    const { requestId, conversationId } = await tab.ask('one');
    await tab.answer(requestId);
    const second = await tab.ask('two', conversationId);
    await until(() => tab.chunks(second.requestId).length > 0, 'the first words');
    host.server.purge(conversationId);
    await until(() => host.ollama.aborted === 1, 'the reply to stop');
    await sleep(50);
    expect(host.store.messages(conversationId)).toEqual([]);
  });

  it('drops a channel when the tab is gone, and stops writing for it', async () => {
    host.ollama.script({ text: 'slow '.repeat(200), pieceDelayMs: 10 });
    const { requestId, conversationId } = await tab.ask('one');
    await until(() => tab.chunks(requestId).length > 0, 'the first words');
    tab.close();
    await until(() => host.controller.state.browsers.length === 0, 'the channel to go');
    await until(() => host.ollama.aborted === 1, 'Ollama to be told');
    expect(host.store.messages(conversationId)).toEqual([]);
  });

  it('forgets an idle tab when it is closed, so its safety code goes from the window', async () => {
    const other = await TestBrowser.open(host.server);
    expect(host.controller.state.browsers).toHaveLength(2);
    other.close();
    await until(() => host.controller.state.browsers.length === 1, 'the closed tab to go');
    expect(host.controller.state.browsers[0].id).toBe(tab.channelId);
  });

  it('keeps at most 20 channels and drops the oldest', async () => {
    const tabs: TestBrowser[] = [];
    for (let i = 0; i < 20; i++) tabs.push(await TestBrowser.open(host.server));
    const codes = host.controller.state.browsers.map((b) => b.id);
    expect(codes).toHaveLength(20);
    expect(codes).not.toContain(tab.channelId);
    tabs.forEach((t) => t.close());
  });

  it('stays silent for a key that is not valid', async () => {
    const other = await TestBrowser.connect(host.server);
    other.socket.emit('e2e:hello', { hostId: host.server.hostId, publicKey: 'AAAA' });
    await until(() => host.controller.state.activity[0].text.includes('key was not valid'), 'the log entry');
    expect(host.controller.state.browsers).toHaveLength(1);
    other.close();
  });
});

describe('what the model gets to read', () => {
  const ask = { type: 'ask' as const, requestId: 'r', conversationId: 'c', text: 'New question', model: 'm', persona: null, creativity: 1 };
  const saved = (count: number, length: number): StoredChatMessage[] =>
    Array.from({ length: count }, (_, i) => ({ id: String(i), role: i % 2 ? 'assistant' : 'user', text: `${i} ${'x'.repeat(length)}`, at: '' }));

  it('is the newest part of the history that fits, starting with a question', () => {
    const messages = buildMessages(ask, saved(40, 1_200));
    const history = messages.slice(1, -1);
    expect(history[0].role).toBe('user');
    expect(history.at(-1)?.content.startsWith('39 ')).toBe(true);
    expect(messages.reduce((sum, m) => sum + estimateTokens(m.content), 0)).toBeLessThanOrEqual(3072);
    expect(buildMessages(ask, []).map((m) => m.role)).toEqual(['system', 'user']);
  });

  it('cuts one message that is too long to send at all', () => {
    const [part] = splitHistory([{ id: '1', role: 'assistant', text: 'y'.repeat(5_000), at: '' }], 2_000);
    expect(JSON.stringify(part).length).toBeLessThan(2_000);
    expect(part[0].text).toContain('too long to send');
  });
});
