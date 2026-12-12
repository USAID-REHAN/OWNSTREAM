import {
  AgentLogLine,
  AgentStepMessage,
  ChatChunk,
  ChatDone,
  ChatFailure,
  ChatRequest,
  RealtimeEvent,
  StoredChatMessage,
} from '@ownstream/shared';
import type { SecureLink } from './secure-link';

/** Loading a model for the first time can take a while; after that chunks arrive many times a second. */
const REPLY_SILENCE_MS = 180_000;
const LOOKUP_TIMEOUT_MS = 20_000;

export type ReplyDone = Extract<ChatDone, { type: 'reply' }> & { complete: boolean };
export type AskInput = Omit<Extract<ChatRequest, { type: 'ask' }>, 'type' | 'requestId'>;

export interface Reply {
  done: Promise<ReplyDone>;
  stop(): Promise<void>;
}

interface Pending {
  /** The PC has the question. Until then the link may close and open again by itself. */
  sent: boolean;
  onChunk(chunk: ChatChunk): void;
  onDone(done: ChatDone): void;
  fail(message: string): void;
}

/** Asks one PC questions through the encrypted link: chat replies, saved messages, models and agent logs. */
export class HostClient {
  private readonly pending = new Map<string, Pending>();
  private readonly lineListeners = new Set<(line: AgentLogLine) => void>();
  private readonly logs = new Map<string, { lines: AgentLogLine[]; end(): void }>();

  constructor(readonly link: SecureLink) {
    link.onMessage((event, body) => this.receive(event, body));
    link.onClose(() => this.failAll('The connection to your PC was lost.', (pending) => pending.sent));
  }

  ask(input: AskInput, onText: (text: string) => void): Reply {
    const requestId = crypto.randomUUID();
    let chunks = 0;
    const done = this.request<ReplyDone>(requestId, { type: 'ask', requestId, ...input }, REPLY_SILENCE_MS, {
      onChunk: (chunk) => {
        if (chunk.type !== 'text') return;
        chunks++;
        onText(chunk.text);
      },
      finish: (end) => (end.type === 'reply' ? { ...end, complete: end.chunks === chunks } : null),
    });
    return { done, stop: () => this.link.send(RealtimeEvent.ChatMsg, { type: 'stop', requestId } satisfies ChatRequest) };
  }

  /** Reads the saved messages of a conversation from the PC. They are stored nowhere else. */
  history(conversationId: string): Promise<StoredChatMessage[]> {
    const requestId = crypto.randomUUID();
    const messages: StoredChatMessage[] = [];
    return this.request(requestId, { type: 'history', requestId, conversationId }, LOOKUP_TIMEOUT_MS, {
      onChunk: (chunk) => {
        if (chunk.type === 'history') messages.push(...chunk.messages);
      },
      finish: (end) => (end.type === 'history' ? messages : null),
    });
  }

  models(): Promise<string[]> {
    const requestId = crypto.randomUUID();
    return this.request(requestId, { type: 'models', requestId }, LOOKUP_TIMEOUT_MS, {
      onChunk: () => undefined,
      finish: (end) => (end.type === 'models' ? end.models : null),
    });
  }

  /** Replays the saved log of one agent task. */
  async taskLog(taskId: string): Promise<AgentLogLine[]> {
    const requestId = crypto.randomUUID();
    return new Promise<AgentLogLine[]>((resolve, reject) => {
      const lines: AgentLogLine[] = [];
      let sent = false;
      const finish = (action: () => void) => {
        clearTimeout(timer);
        stop();
        this.logs.delete(requestId);
        action();
      };
      const timer = setTimeout(() => finish(() => reject(new Error('Your PC did not send the log in time.'))), LOOKUP_TIMEOUT_MS);
      const stop = this.link.onClose(() => sent && finish(() => reject(new Error('The connection to your PC was lost.'))));
      this.logs.set(requestId, { lines, end: () => finish(() => resolve(lines)) });
      this.link.send(RealtimeEvent.AgentLogFetch, { requestId, taskId }).then(
        () => (sent = true),
        (error: Error) => finish(() => reject(error)),
      );
    });
  }

  /** Live log lines of running tasks. */
  onTaskLine(listener: (line: AgentLogLine) => void): () => void {
    this.lineListeners.add(listener);
    return () => this.lineListeners.delete(listener);
  }

  private request<T>(
    requestId: string,
    body: ChatRequest,
    silenceMs: number,
    { onChunk, finish }: { onChunk(chunk: ChatChunk): void; finish(done: ChatDone): T | null },
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const fail = (message: string) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(new Error(message));
      };
      const restartTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => fail('Your PC stopped answering.'), silenceMs);
      };
      restartTimer();
      const pending: Pending = {
        sent: false,
        fail,
        onChunk: (chunk) => {
          restartTimer();
          onChunk(chunk);
        },
        onDone: (done) => {
          const result = finish(done);
          if (result === null) return fail('Your PC sent an answer this page does not understand.');
          clearTimeout(timer);
          this.pending.delete(requestId);
          resolve(result);
        },
      };
      this.pending.set(requestId, pending);
      this.link.send(RealtimeEvent.ChatMsg, body).then(
        () => (pending.sent = true),
        (error: Error) => fail(error.message),
      );
    });
  }

  private receive(event: string, body: unknown): void {
    if (event === RealtimeEvent.AgentStep) return this.receiveStep(body as AgentStepMessage);
    const message = body as ChatChunk | ChatDone | ChatFailure;
    if (message.type === 'error') {
      // Without a request ID the PC could not read the question at all, so nothing else will answer it.
      if (message.requestId === null) this.failAll(message.message);
      else this.pending.get(message.requestId)?.fail(message.message);
      return;
    }
    const pending = this.pending.get(message.requestId);
    if (event === RealtimeEvent.ChatChunk) pending?.onChunk(message as ChatChunk);
    else if (event === RealtimeEvent.ChatDone) pending?.onDone(message as ChatDone);
  }

  private receiveStep(step: AgentStepMessage): void {
    if (step.type === 'log_end') this.logs.get(step.requestId)?.end();
    else if (step.requestId) this.logs.get(step.requestId)?.lines.push(step.line);
    else this.lineListeners.forEach((listener) => listener(step.line));
  }

  private failAll(message: string, which: (pending: Pending) => boolean = () => true): void {
    [...this.pending.values()].filter(which).forEach((pending) => pending.fail(message));
  }
}
