import {
  deriveKey,
  E2eWelcomePayload,
  newKeyPair,
  open,
  RealtimeEvent,
  RelayedPayload,
  safetyCode,
  seal,
} from '@ownstream/shared';
import { Store } from '@/lib/store';
import type { RealtimeClient } from './realtime-client';

const WELCOME_TIMEOUT_MS = 15_000;

/** Everything the PC sends inside the encrypted channel. */
const SEALED_EVENTS = [RealtimeEvent.ChatChunk, RealtimeEvent.ChatDone, RealtimeEvent.ChatError, RealtimeEvent.AgentStep];

export interface LinkState {
  status: 'closed' | 'opening' | 'open';
  /** Six digits that are the same on the PC when nobody changed the keys on the way. */
  safetyCode: string | null;
}

interface Channel {
  channelId: string;
  key: Promise<CryptoKey>;
  /** Messages are decrypted one after another, so they stay in order. */
  queue: Promise<void>;
}

type Listener = (event: string, body: unknown) => void;

/**
 * The end-to-end encrypted channel between this browser tab and one PC. The keys are made fresh in this
 * tab and on the PC, so the server in the middle only passes on text it cannot read.
 */
export class SecureLink {
  readonly state = new Store<LinkState>({ status: 'closed', safetyCode: null });
  private channel: Promise<Channel> | null = null;
  private current: Channel | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly closeListeners = new Set<() => void>();
  private readonly welcomes = new Map<string, (welcome: E2eWelcomePayload) => void>();
  private readonly unsubscribe: (() => void)[];

  constructor(
    private readonly realtime: RealtimeClient,
    private readonly hostId: string,
  ) {
    const ifMine = (close: boolean) => (payload: { hostId: string }) => {
      if (close && payload.hostId === this.hostId) this.close();
    };
    this.unsubscribe = [
      realtime.on<E2eWelcomePayload>(RealtimeEvent.E2eWelcome, (welcome) => this.welcomes.get(welcome.channelId)?.(welcome)),
      ...SEALED_EVENTS.map((event) => realtime.on<RelayedPayload>(event, (message) => this.receive(event, message))),
      realtime.on('closed', () => this.close()),
      // The server drops the channel in each of these cases, so it must be opened again.
      realtime.on(RealtimeEvent.HostOffline, ifMine(true)),
      realtime.on(RealtimeEvent.HostOnline, ifMine(true)),
      realtime.on<{ hostId: string; mode: string }>(RealtimeEvent.ModeChanged, (change) => ifMine(change.mode !== 'ai')(change)),
    ];
  }

  dispose(): void {
    this.close();
    this.unsubscribe.forEach((stop) => stop());
  }

  onMessage(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  /** Opens the channel, or returns the one that is already open. */
  async ensureOpen(): Promise<void> {
    await this.getChannel();
  }

  /** Encrypts a message and sends it. If the server no longer knows the channel, opens a new one and sends again. */
  async send(event: string, body: unknown): Promise<void> {
    try {
      await this.sendOnce(event, body);
    } catch (error) {
      if ((error as Error).message !== 'Unknown channel') throw error;
      this.close();
      await this.sendOnce(event, body);
    }
  }

  private async sendOnce(event: string, body: unknown): Promise<void> {
    const { channelId, key } = await this.getChannel();
    await this.realtime.send(event, { channelId, ...(await seal(await key, body)) });
  }

  private getChannel(): Promise<Channel> {
    if (this.channel) return this.channel;
    this.state.set({ status: 'opening', safetyCode: null });
    const opening = this.handshake();
    this.channel = opening;
    opening.catch(() => {
      if (this.channel === opening) this.close();
    });
    return opening;
  }

  private async handshake(): Promise<Channel> {
    const { kp, publicKey } = await newKeyPair();
    const { channelId } = await this.realtime.send<{ channelId: string }>(RealtimeEvent.E2eHello, { hostId: this.hostId, publicKey });

    const welcome = this.waitForWelcome(channelId);
    const key = welcome.then((w) => deriveKey(kp, w.publicKey, channelId));
    key.catch(() => undefined); // Reported by the await below; this only stops a second "unhandled" warning.
    const channel: Channel = { channelId, key, queue: Promise.resolve() };
    this.current = channel;

    const { publicKey: hostKey } = await welcome;
    await key;
    if (this.current !== channel) throw new Error('The connection to your PC was lost. Please try again.');
    this.state.set({ status: 'open', safetyCode: await safetyCode(publicKey, hostKey) });
    return channel;
  }

  private waitForWelcome(channelId: string): Promise<E2eWelcomePayload> {
    return new Promise<E2eWelcomePayload>((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.welcomes.delete(channelId);
        stop();
      };
      const fail = (message: string) => {
        done();
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail('Your PC did not answer. Check that Ownstream Host is running and not paused.'), WELCOME_TIMEOUT_MS);
      const stop = this.onClose(() => fail('The connection to your PC was lost. Please try again.'));
      this.welcomes.set(channelId, (welcome) => {
        done();
        resolve(welcome);
      });
    });
  }

  private receive(event: string, { channelId, ...sealed }: RelayedPayload): void {
    const channel = this.current;
    if (!channel || channel.channelId !== channelId) return;
    channel.queue = channel.queue.then(async () => {
      try {
        const body = await open<unknown>(await channel.key, sealed);
        this.listeners.forEach((listener) => listener(event, body));
      } catch {
        // Changed on the way, or sealed with another key. It is never shown or acted on.
        console.warn('An encrypted message could not be read and was ignored.');
      }
    });
  }

  private close(): void {
    if (!this.channel && !this.current) return;
    this.channel = null;
    this.current = null;
    this.state.set({ status: 'closed', safetyCode: null });
    [...this.closeListeners].forEach((listener) => listener());
  }
}
