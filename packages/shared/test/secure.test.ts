import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveKey, newKeyPair, open, seal } from '../src/e2e';
import { ChatRequest, MAX_QUESTION_LENGTH, parseAgentLogRequest, parseChatRequest } from '../src/secure';

const CONVERSATION = '11111111-1111-4111-8111-111111111111';
const ask: ChatRequest = {
  type: 'ask',
  requestId: 'r-1',
  conversationId: CONVERSATION,
  text: 'Explain WebRTC in simple words.',
  model: 'qwen2.5:3b',
  persona: { name: 'Study helper', systemPrompt: 'You are a patient tutor.' },
  creativity: 0.7,
};

describe('secure message contract', () => {
  it('accepts every kind of request and drops unknown fields', () => {
    assert.deepEqual(parseChatRequest({ ...ask, extra: 'x' }), ask);
    assert.deepEqual(parseChatRequest({ ...ask, persona: null }), { ...ask, persona: null });
    assert.deepEqual(parseChatRequest({ type: 'stop', requestId: 'r-1' }), { type: 'stop', requestId: 'r-1' });
    assert.deepEqual(parseChatRequest({ type: 'models', requestId: 'r-2' }), { type: 'models', requestId: 'r-2' });
    assert.deepEqual(parseChatRequest({ type: 'history', requestId: 'r-3', conversationId: CONVERSATION }), {
      type: 'history',
      requestId: 'r-3',
      conversationId: CONVERSATION,
    });
  });

  const bad: Array<[string, unknown]> = [
    ['nothing', null],
    ['an unknown type', { type: 'shell', requestId: 'r', conversationId: CONVERSATION }],
    ['a missing request ID', { ...ask, requestId: undefined }],
    ['a conversation ID that is not a UUID', { ...ask, conversationId: '../../etc' }],
    ['an empty question', { ...ask, text: '   ' }],
    ['a question that is too long', { ...ask, text: 'a'.repeat(MAX_QUESTION_LENGTH + 1) }],
    ['a model name with spaces', { ...ask, model: 'qwen; rm -rf' }],
    ['a creativity above 1.5', { ...ask, creativity: 2 }],
    ['a persona without a prompt', { ...ask, persona: { name: 'x' } }],
  ];
  for (const [name, body] of bad) {
    it(`refuses ${name}`, () => assert.equal(parseChatRequest(body), null));
  }

  it('checks agent log requests', () => {
    assert.deepEqual(parseAgentLogRequest({ requestId: 'r', taskId: CONVERSATION }), { requestId: 'r', taskId: CONVERSATION });
    assert.equal(parseAgentLogRequest({ requestId: 'r', taskId: 'nope' }), null);
    assert.equal(parseAgentLogRequest({ taskId: CONVERSATION }), null);
  });

  it('survives sealing and opening', async () => {
    const browser = await newKeyPair();
    const host = await newKeyPair();
    const browserKey = await deriveKey(browser.kp, host.publicKey, 'c');
    const hostKey = await deriveKey(host.kp, browser.publicKey, 'c');
    assert.deepEqual(parseChatRequest(await open(hostKey, await seal(browserKey, ask))), ask);
  });
});
