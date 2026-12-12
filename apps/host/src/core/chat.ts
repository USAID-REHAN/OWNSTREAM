import {
  CHUNK_INTERVAL_MS,
  ChatChunk,
  ChatDone,
  ChatFailure,
  ChatRequest,
  MAX_PLAINTEXT_CHARS,
  RealtimeEvent,
  StoredChatMessage,
} from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import type { Channel, ChannelManager } from './channels';
import { OllamaClient, OllamaError, OllamaMessage } from './ollama';
import type { HostStore } from './store';

type AskRequest = Extract<ChatRequest, { type: 'ask' }>;

/** How much text the model reads at once, in tokens. Part of it is kept free for the answer. */
export const CONTEXT_TOKENS = 4096;
const ANSWER_TOKENS = 1024;
const DEFAULT_PROMPT = 'You run on the PC of the person who is asking. Answer clearly, correctly and not longer than needed.';
/** A small model can get stuck repeating itself; a longer reply than this is cut off. */
const MAX_REPLY_CHARS = 40_000;
/** Room for the fields around the messages in one history chunk. */
const CHUNK_OVERHEAD = 500;

interface RunningReply {
  requestId: string;
  conversationId: string;
  abort: AbortController;
}

/** Why a reply ended early. Only a stop keeps the text that was already written. */
type EndReason = { kind: 'stop' } | { kind: 'cancel'; message: string | null };

export interface ChatServiceDeps {
  store: HostStore;
  ollama: OllamaClient;
  channels: Pick<ChannelManager, 'sendSealed'>;
  /** Called with the name of the model before it is used. */
  onModelUsed?: (model: string) => void;
}

/** Answers encrypted chat requests with the local model (Implementation Plan section 12.2). */
export class ChatService {
  /** One reply at a time per browser tab. The key is the channel ID. */
  private readonly running = new Map<string, RunningReply>();
  private readonly working = new Set<Promise<void>>();

  constructor(private readonly deps: ChatServiceDeps) {}

  async handle(channel: Channel, request: ChatRequest): Promise<void> {
    const work = this.answer(channel, request);
    this.working.add(work);
    try {
      await work;
    } finally {
      this.working.delete(work);
    }
  }

  private answer(channel: Channel, request: ChatRequest): Promise<void> {
    switch (request.type) {
      case 'ask':
        return this.ask(channel, request);
      case 'stop':
        return this.stop(channel, request.requestId);
      case 'history':
        return this.history(channel, request.requestId, request.conversationId);
      case 'models':
        return this.models(channel, request.requestId);
    }
  }

  /**
   * Ends every running reply, for example because a game is about to start. Resolves when the browser
   * tabs have been told, so their channels can be closed after that.
   */
  async cancelAll(message: string): Promise<void> {
    for (const reply of this.running.values()) reply.abort.abort({ kind: 'cancel', message } satisfies EndReason);
    await Promise.allSettled(this.working);
  }

  /** chat:purge: the user deleted this conversation on the website. */
  purge(conversationId: string): void {
    for (const reply of this.running.values()) {
      if (reply.conversationId === conversationId) reply.abort.abort({ kind: 'cancel', message: null } satisfies EndReason);
    }
    this.deps.store.deleteConversation(conversationId);
  }

  private async ask(channel: Channel, request: AskRequest): Promise<void> {
    const { requestId, conversationId, model } = request;
    if (this.running.has(channel.id)) {
      return this.fail(channel, requestId, 'The PC is still answering your last question. Wait for it, or press Stop.');
    }
    const abort = new AbortController();
    const onClosed = () => abort.abort({ kind: 'cancel', message: null } satisfies EndReason);
    channel.closed.addEventListener('abort', onClosed, { once: true });
    this.running.set(channel.id, { requestId, conversationId, abort });

    const question: StoredChatMessage = { id: randomUUID(), role: 'user', text: request.text, at: new Date().toISOString() };
    const reply = new ReplyWriter((chunk) => void this.deps.channels.sendSealed(channel, RealtimeEvent.ChatChunk, chunk), requestId);
    let tokensPerSecond: number | null = null;
    try {
      this.deps.onModelUsed?.(model);
      const messages = buildMessages(request, this.deps.store.messages(conversationId));
      const options = { temperature: request.creativity, num_ctx: CONTEXT_TOKENS };
      const result = await this.deps.ollama.chat({
        model,
        messages,
        options,
        signal: abort.signal,
        onText: (text) => {
          reply.add(text);
          if (reply.text.length >= MAX_REPLY_CHARS) abort.abort({ kind: 'stop' } satisfies EndReason);
        },
      });
      tokensPerSecond = result.tokensPerSecond;
    } catch (err) {
      const reason = abort.signal.aborted ? (abort.signal.reason as EndReason) : null;
      if (reason?.kind !== 'stop') {
        reply.discard();
        const message = reason ? reason.message : describe(err);
        if (message) await this.fail(channel, requestId, message);
        return;
      }
    } finally {
      this.running.delete(channel.id);
      channel.closed.removeEventListener('abort', onClosed);
    }

    const stopped = abort.signal.aborted;
    reply.flush();
    if (!reply.text.trim() && !stopped) {
      return this.fail(channel, requestId, 'The model gave an empty answer. Try asking in other words.');
    }
    const answer: StoredChatMessage = { id: randomUUID(), role: 'assistant', text: reply.text, at: new Date().toISOString(), model };
    if (reply.text.trim()) this.deps.store.saveExchange(conversationId, question, answer);
    await this.done(channel, {
      type: 'reply',
      requestId,
      chunks: reply.chunks,
      message: { id: answer.id, at: answer.at, model },
      stopped,
      tokensPerSecond,
    });
  }

  private async stop(channel: Channel, requestId: string): Promise<void> {
    const reply = this.running.get(channel.id);
    if (reply?.requestId === requestId) reply.abort.abort({ kind: 'stop' } satisfies EndReason);
  }

  private async history(channel: Channel, requestId: string, conversationId: string): Promise<void> {
    const parts = splitHistory(this.deps.store.messages(conversationId));
    parts.forEach((messages, seq) => {
      const chunk: ChatChunk = { type: 'history', requestId, seq, messages };
      void this.deps.channels.sendSealed(channel, RealtimeEvent.ChatChunk, chunk);
    });
    await this.done(channel, { type: 'history', requestId, chunks: parts.length });
  }

  private async models(channel: Channel, requestId: string): Promise<void> {
    try {
      const models = await this.deps.ollama.models();
      await this.done(channel, { type: 'models', requestId, chunks: 0, models: models.slice(0, 200) });
    } catch (err) {
      await this.fail(channel, requestId, describe(err));
    }
  }

  private async done(channel: Channel, message: ChatDone): Promise<void> {
    await this.deps.channels.sendSealed(channel, RealtimeEvent.ChatDone, message);
  }

  private async fail(channel: Channel, requestId: string, message: string): Promise<void> {
    const failure: ChatFailure = { type: 'error', requestId, message };
    await this.deps.channels.sendSealed(channel, RealtimeEvent.ChatError, failure);
  }
}

/** Collects the text of the model and sends it on about every 50 ms, so the server is not flooded. */
class ReplyWriter {
  text = '';
  chunks = 0;
  private unsent = '';
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly send: (chunk: ChatChunk) => void,
    private readonly requestId: string,
  ) {}

  add(text: string): void {
    this.text += text;
    this.unsent += text;
    this.timer ??= setTimeout(() => this.flush(), CHUNK_INTERVAL_MS);
  }

  flush(): void {
    this.discardTimer();
    // One chunk can never come near the size limit of the server, even if every character needs an escape.
    for (; this.unsent; this.unsent = this.unsent.slice(8_000)) {
      this.send({ type: 'text', requestId: this.requestId, seq: this.chunks++, text: this.unsent.slice(0, 8_000) });
    }
  }

  discard(): void {
    this.discardTimer();
    this.unsent = '';
  }

  private discardTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** The persona, then as many of the latest saved messages as fit, then the new question. */
export function buildMessages(request: AskRequest, saved: StoredChatMessage[]): OllamaMessage[] {
  const system = request.persona?.systemPrompt ?? DEFAULT_PROMPT;
  let budget = CONTEXT_TOKENS - ANSWER_TOKENS - estimateTokens(system) - estimateTokens(request.text);

  const history: OllamaMessage[] = [];
  for (const message of [...saved].reverse()) {
    budget -= estimateTokens(message.text);
    if (budget < 0) break;
    history.unshift({ role: message.role, content: message.text });
  }
  // A history that starts in the middle of an exchange confuses small models.
  while (history[0]?.role === 'assistant') history.shift();
  return [{ role: 'system', content: system }, ...history, { role: 'user', content: request.text }];
}

/** A rough guess: about four English letters per token, but nearly one token per letter in Urdu or Chinese. */
export function estimateTokens(text: string): number {
  let other = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) other += 1;
  return Math.ceil((text.length - other) / 4 + other / 1.5) + 4;
}

/** Splits saved messages into parts that each fit into one encrypted message. */
export function splitHistory(messages: StoredChatMessage[], limit = MAX_PLAINTEXT_CHARS - CHUNK_OVERHEAD): StoredChatMessage[][] {
  const parts: StoredChatMessage[][] = [];
  let size = Infinity;
  for (const original of messages) {
    const message = fit(original, limit);
    const length = JSON.stringify(message).length + 1;
    if (size + length > limit) {
      parts.push([]);
      size = 0;
    }
    parts[parts.length - 1].push(message);
    size += length;
  }
  return parts;
}

/** Cuts the text of a message that is too long on its own. */
function fit(message: StoredChatMessage, limit: number): StoredChatMessage {
  let { text } = message;
  while (JSON.stringify({ ...message, text }).length >= limit && text.length > 0) text = text.slice(0, Math.floor(text.length * 0.8));
  return text === message.text ? message : { ...message, text: `${text.slice(0, -40)}\n[The rest was too long to send]` };
}

function describe(err: unknown): string {
  return err instanceof OllamaError ? err.message : 'Something went wrong on the PC while it was answering. Try again.';
}
