import {
  AgentLogRequest,
  ChatRequest,
  deriveKey,
  newKeyPair,
  open,
  RealtimeAck,
  RealtimeEvent,
  RelayedPayload,
  safetyCode,
  seal,
} from '@ownstream/shared';
import type { Socket } from 'socket.io-client';

type Handler = (payload: unknown) => void;

/**
 * Stands in for the Socket.IO connection, with a small server and a paired PC behind it. The key exchange
 * and the encryption are the real ones, so the tests check what actually leaves the browser.
 */
export class FakePc {
  readonly hostId = '11111111-1111-4111-8111-111111111111';
  /** Every payload the website sent, as the server would see it. */
  readonly sent: { event: string; payload: unknown }[] = [];
  readonly tokens: string[] = [];
  mode: 'ai' | 'streaming' = 'ai';
  online = true;
  goodToken = 'good-token';
  /** How the PC answers a decrypted question. */
  onRequest: (request: ChatRequest) => void | Promise<void> = () => undefined;
  onLogRequest: (request: AgentLogRequest) => void | Promise<void> = () => undefined;
  hostSafetyCode = '';
  connected = false;

  private readonly handlers = new Map<string, Set<Handler>>();
  private anyHandler: ((event: string, payload: unknown) => void) | null = null;
  private channel: { id: string; key: CryptoKey } | null = null;
  private channels = 0;

  /** The part of a Socket.IO client that the website uses. */
  readonly socket = {
    on: (event: string, handler: Handler) => this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler)),
    onAny: (handler: (event: string, payload: unknown) => void) => (this.anyHandler = handler),
    offAny: () => (this.anyHandler = null),
    removeAllListeners: () => this.handlers.clear(),
    connect: () => {
      this.socket.connected = true;
      queueMicrotask(() => this.fire('connect'));
    },
    disconnect: () => this.drop('io client disconnect'),
    connected: false,
    timeout: () => ({ emitWithAck: (event: string, payload: unknown) => this.receive(event, payload) }),
  };

  asSocket(): Socket {
    return this.socket as unknown as Socket;
  }

  /** The connection is lost, for one of Socket.IO's reasons. */
  drop(reason: string): void {
    if (!this.socket.connected) return;
    this.socket.connected = false;
    this.channel = null;
    this.fire('disconnect', reason);
  }

  /** An event from the server to the browser. */
  push(event: string, payload: unknown): void {
    this.anyHandler?.(event, payload);
  }

  /** The PC seals a message and the server passes it on. */
  async reply(event: string, body: unknown): Promise<void> {
    if (!this.channel) throw new Error('No channel');
    this.push(event, { channelId: this.channel.id, ...(await seal(this.channel.key, body)) });
  }

  /** The server forgets the channel, for example after a restart. */
  forgetChannel(): void {
    this.channel = null;
  }

  get channelsOpened(): number {
    return this.channels;
  }

  private fire(event: string, payload?: unknown): void {
    this.handlers.get(event)?.forEach((handler) => handler(payload));
  }

  private async receive(event: string, payload: unknown): Promise<RealtimeAck> {
    this.sent.push({ event, payload });
    switch (event) {
      case RealtimeEvent.ViewerHello: {
        const { token } = payload as { token: string };
        this.tokens.push(token);
        if (token !== this.goodToken) return { ok: false, error: 'Invalid or expired token' };
        return { ok: true, hosts: this.online ? [{ hostId: this.hostId, mode: this.mode }] : [] } as RealtimeAck;
      }
      case RealtimeEvent.ModeSet: {
        const { mode } = payload as { mode: 'ai' | 'streaming' };
        this.mode = mode;
        setTimeout(() => this.push(RealtimeEvent.ModeChanged, { hostId: this.hostId, mode }), 5);
        return { ok: true };
      }
      case RealtimeEvent.E2eHello:
        return this.openChannel((payload as { publicKey: string }).publicKey);
      case RealtimeEvent.ChatMsg:
      case RealtimeEvent.AgentLogFetch: {
        const message = payload as RelayedPayload;
        if (!this.channel || this.channel.id !== message.channelId) return { ok: false, error: 'Unknown channel' };
        const body = await open<never>(this.channel.key, message);
        setTimeout(() => void (event === RealtimeEvent.ChatMsg ? this.onRequest(body) : this.onLogRequest(body)), 0);
        return { ok: true };
      }
      default:
        return { ok: true };
    }
  }

  private async openChannel(viewerKey: string): Promise<RealtimeAck> {
    if (this.mode !== 'ai') return { ok: false, error: 'Switch the host to AI mode first' };
    const id = `22222222-2222-4222-8222-${String(++this.channels).padStart(12, '0')}`;
    const { kp, publicKey } = await newKeyPair();
    this.channel = { id, key: await deriveKey(kp, viewerKey, id) };
    this.hostSafetyCode = await safetyCode(viewerKey, publicKey);
    setTimeout(() => this.push(RealtimeEvent.E2eWelcome, { channelId: id, publicKey }), 0);
    return { ok: true, channelId: id } as RealtimeAck;
  }
}
