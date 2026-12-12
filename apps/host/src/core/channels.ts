import {
  AgentLogRequest,
  ChatRequest,
  MAX_PLAINTEXT_CHARS,
  RealtimeAck,
  RealtimeEvent,
  RelayedPayload,
  deriveKey,
  newKeyPair,
  open,
  parseAgentLogRequest,
  parseChatRequest,
  safetyCode,
  seal,
} from '@ownstream/shared';
import { parseChannelHello, parseChannelId, parseRelayed } from './payloads';

export const MAX_CHANNELS = 20;
/** How many used IVs a channel remembers, to ignore a message that is sent a second time. */
const MAX_REMEMBERED_IVS = 5_000;

/** One encrypted connection to one browser tab. */
export interface Channel {
  readonly id: string;
  /** The same six digits are shown on the website, so the user can compare them. */
  readonly safetyCode: string;
  readonly openedAt: string;
  /** Aborted when the channel is dropped; running work for it stops. */
  readonly closed: AbortSignal;
}

interface OpenChannel extends Channel {
  key: CryptoKey;
  close: AbortController;
  seenIvs: Set<string>;
  /** Encrypting and decrypting take time; these keep messages in the order they were sent. */
  outgoing: Promise<unknown>;
  incoming: Promise<unknown>;
}

export interface ChannelEvents {
  /** Null when a browser may open a channel now, otherwise the reason it may not. */
  refusal: () => string | null;
  onChatRequest: (channel: Channel, request: ChatRequest) => void;
  onLogRequest: (channel: Channel, request: AgentLogRequest) => void;
  onChange: () => void;
  log: (text: string) => void;
}

/**
 * The encrypted channels with the user's browser tabs (Implementation Plan section 12.2). Each one has
 * fresh keys on both sides, so the server that passes the messages on can never read them.
 */
export class ChannelManager {
  private readonly channels = new Map<string, OpenChannel>();

  constructor(
    private readonly send: (event: string, payload: unknown) => Promise<RealtimeAck>,
    private readonly events: ChannelEvents,
  ) {}

  list(): Channel[] {
    return [...this.channels.values()];
  }

  /** e2e:hello: a browser tab wants to talk. Refusing is silent, the browser gives up by itself. */
  async handleHello(body: unknown): Promise<void> {
    const hello = parseChannelHello(body);
    if (!hello) return;
    const refusal = this.events.refusal();
    if (refusal) return this.events.log(`Did not answer a browser: ${refusal}`);

    let channel: OpenChannel;
    let publicKey: string;
    try {
      const mine = await newKeyPair();
      publicKey = mine.publicKey;
      const close = new AbortController();
      channel = {
        id: hello.channelId,
        key: await deriveKey(mine.kp, hello.publicKey, hello.channelId),
        safetyCode: await safetyCode(mine.publicKey, hello.publicKey),
        openedAt: new Date().toISOString(),
        close,
        closed: close.signal,
        seenIvs: new Set(),
        outgoing: Promise.resolve(),
        incoming: Promise.resolve(),
      };
    } catch {
      return this.events.log('Did not answer a browser: its key was not valid');
    }
    // The PC may have been paused or switched while the key was made.
    if (this.events.refusal()) return;

    this.drop(channel.id);
    for (const oldest of this.channels.keys()) {
      if (this.channels.size < MAX_CHANNELS) break;
      this.drop(oldest);
    }
    this.channels.set(channel.id, channel);
    const ack = await this.send(RealtimeEvent.E2eWelcome, { channelId: channel.id, publicKey });
    if (!ack.ok) return this.drop(channel.id);
    if (!channel.closed.aborted) {
      this.events.log(`A browser opened a secure chat (safety code ${channel.safetyCode})`);
      this.events.onChange();
    }
  }

  /** e2e:closed: the browser tab is gone. Its running answer stops, because nobody would read it. */
  handleClosed(body: unknown): void {
    const channelId = parseChannelId(body);
    if (channelId) this.drop(channelId);
  }

  handleChat(body: unknown): Promise<void> {
    return this.receive(body, (channel, data) => {
      const request = parseChatRequest(data);
      if (request) return this.events.onChatRequest(channel, request);
      const requestId = (data as { requestId?: unknown } | null)?.requestId;
      this.complain(channel, 'The PC did not understand this message', typeof requestId === 'string' ? requestId.slice(0, 64) : null);
    });
  }

  handleLogFetch(body: unknown): Promise<void> {
    return this.receive(body, (channel, data) => {
      const request = parseAgentLogRequest(data);
      if (request) this.events.onLogRequest(channel, request);
      else this.complain(channel, 'The PC did not understand this message', null);
    });
  }

  /**
   * Encrypts and sends one message to a browser tab. Messages of one channel arrive in the order of the
   * calls. Resolves to false when the channel is gone.
   */
  async sendSealed(channel: Channel, event: string, data: unknown): Promise<boolean> {
    const target = this.channels.get(channel.id);
    if (!target || target.closed !== channel.closed) return false;
    if (JSON.stringify(data).length > MAX_PLAINTEXT_CHARS) throw new Error(`${event} is too long for one message`);

    const sent = target.outgoing.then(async () => {
      if (target.closed.aborted) return null;
      const sealed = await seal(target.key, data);
      if (target.closed.aborted) return null;
      const payload: RelayedPayload = { channelId: target.id, ...sealed };
      // Wrapped, so the next message does not wait for the answer to this one.
      return { ack: this.send(event, payload) };
    });
    target.outgoing = sent.catch(() => undefined);
    const ack = await (await sent)?.ack;
    if (ack && !ack.ok && ack.error === 'Unknown channel') this.drop(target.id);
    return ack?.ok === true;
  }

  /** Sends the same message to every open browser tab. */
  broadcast(event: string, data: unknown): void {
    for (const channel of this.channels.values()) void this.sendSealed(channel, event, data);
  }

  drop(channelId: string): void {
    const channel = this.channels.get(channelId);
    if (!channel) return;
    this.channels.delete(channelId);
    channel.close.abort();
    this.events.onChange();
  }

  dropAll(): void {
    for (const id of [...this.channels.keys()]) this.drop(id);
  }

  private async receive(body: unknown, handle: (channel: Channel, data: unknown) => void): Promise<void> {
    const message = parseRelayed(body);
    const channel = message && this.channels.get(message.channelId);
    if (!message || !channel) return;

    const work = channel.incoming.then(async () => {
      // A fresh IV is used for every message, so a known one means somebody sent an old message again.
      if (channel.seenIvs.has(message.iv)) return;
      let data: unknown;
      try {
        data = await open(channel.key, message);
      } catch {
        return this.complain(channel, 'A message could not be read and was ignored', null);
      }
      if (channel.closed.aborted) return;
      this.remember(channel, message.iv);
      handle(channel, data);
    });
    channel.incoming = work.catch(() => undefined);
    return work;
  }

  private remember(channel: OpenChannel, iv: string): void {
    channel.seenIvs.add(iv);
    if (channel.seenIvs.size <= MAX_REMEMBERED_IVS) return;
    for (const oldest of channel.seenIvs) {
      channel.seenIvs.delete(oldest);
      break;
    }
  }

  private complain(channel: Channel, message: string, requestId: string | null): void {
    void this.sendSealed(channel, RealtimeEvent.ChatError, { type: 'error', requestId, message });
  }
}
