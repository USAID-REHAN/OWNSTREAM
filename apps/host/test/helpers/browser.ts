import {
  AgentStepMessage,
  ChatChunk,
  ChatDone,
  ChatFailure,
  ChatRequest,
  E2eWelcomePayload,
  RealtimeAck,
  RealtimeEvent,
  RelayedPayload,
  deriveKey,
  newKeyPair,
  open,
  safetyCode,
  seal,
} from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { io, Socket } from 'socket.io-client';
import type { FakeServer } from './fake-server';
import { until } from './host';

export type Received = { event: string; data: ChatChunk | ChatDone | ChatFailure | AgentStepMessage };
type Ask = Extract<ChatRequest, { type: 'ask' }>;

/** One browser tab of the website: a real socket and real encryption. */
export class TestBrowser {
  channelId = '';
  safetyCode = '';
  readonly received: Received[] = [];
  private key!: CryptoKey;

  private constructor(
    readonly socket: Socket,
    private readonly server: FakeServer,
  ) {}

  static async open(server: FakeServer): Promise<TestBrowser> {
    const tab = await TestBrowser.connect(server);
    const ack = await tab.hello();
    if (!ack) throw new Error('The host did not answer the key exchange');
    return tab;
  }

  static async connect(server: FakeServer): Promise<TestBrowser> {
    const socket = io(`${server.url}/realtime`, { transports: ['websocket'], forceNew: true, reconnection: false });
    const tab = new TestBrowser(socket, server);
    await new Promise<void>((ready) => socket.on('connect', ready));
    await socket.emitWithAck(RealtimeEvent.ViewerHello, { token: 'user' });
    return tab;
  }

  /** The key exchange. Resolves to false when the host stays silent. */
  async hello(waitMs = 3_000): Promise<boolean> {
    const mine = await newKeyPair();
    const welcome = new Promise<E2eWelcomePayload | null>((resolve) => {
      this.socket.once(RealtimeEvent.E2eWelcome, resolve);
      setTimeout(() => resolve(null), waitMs);
    });
    const ack = (await this.socket.emitWithAck(RealtimeEvent.E2eHello, { hostId: this.server.hostId, publicKey: mine.publicKey })) as RealtimeAck<{ channelId: string }>;
    if (!ack.ok) return false;
    this.channelId = ack.channelId;
    const answer = await welcome;
    if (!answer) return false;
    this.key = await deriveKey(mine.kp, answer.publicKey, this.channelId);
    this.safetyCode = await safetyCode(mine.publicKey, answer.publicKey);

    let order = Promise.resolve();
    for (const event of [RealtimeEvent.ChatChunk, RealtimeEvent.ChatDone, RealtimeEvent.ChatError, RealtimeEvent.AgentStep]) {
      this.socket.on(event, (payload: RelayedPayload) => {
        order = order.then(async () => {
          this.received.push({ event, data: await open(this.key, payload) });
        });
      });
    }
    return true;
  }

  async sealed(data: unknown): Promise<RelayedPayload> {
    return { channelId: this.channelId, ...(await seal(this.key, data)) };
  }

  async send(event: string, data: unknown): Promise<void> {
    this.socket.emit(event, await this.sealed(data));
  }

  async ask(text: string, conversationId: string = randomUUID(), extra: Partial<Ask> = {}): Promise<{ requestId: string; conversationId: string }> {
    const requestId = randomUUID();
    const request: Ask = { type: 'ask', requestId, conversationId, text, model: 'qwen2.5:3b', persona: null, creativity: 0.7, ...extra };
    await this.send(RealtimeEvent.ChatMsg, request);
    return { requestId, conversationId };
  }

  /** Waits for chat:done or chat:error of a request. */
  async answer(requestId: string): Promise<ChatDone | ChatFailure> {
    const isEnd = (m: Received) => (m.event === RealtimeEvent.ChatDone || m.event === RealtimeEvent.ChatError) && (m.data as ChatDone).requestId === requestId;
    await until(() => this.received.some(isEnd), 'an answer to the question');
    return this.received.find(isEnd)!.data as ChatDone | ChatFailure;
  }

  chunks(requestId: string): ChatChunk[] {
    return this.received.filter((m) => m.event === RealtimeEvent.ChatChunk && (m.data as ChatChunk).requestId === requestId).map((m) => m.data as ChatChunk);
  }

  textOf(requestId: string): string {
    return this.chunks(requestId).map((c) => (c.type === 'text' ? c.text : '')).join('');
  }

  steps(): AgentStepMessage[] {
    return this.received.filter((m) => m.event === RealtimeEvent.AgentStep).map((m) => m.data as AgentStepMessage);
  }

  close(): void {
    this.socket.disconnect();
  }
}
