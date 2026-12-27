import { AppMode, HostHeartbeatPayload, LoadPart, LoadWatch, REALTIME_NAMESPACE, RealtimeAck, RealtimeEvent } from '@ownstream/shared';
import { io, Socket } from 'socket.io-client';
import { Store } from '@/lib/store';

export type Connection = 'connecting' | 'connected' | 'disconnected';

/** What this browser knows right now about one online PC. */
export interface LiveHost {
  mode: AppMode;
  cpu: number | null;
  gpu: number | null;
  ram: number | null;
  /** The parts of the PC that have had no room left for a while. */
  full: LoadPart[];
}

export interface LiveState {
  connection: Connection;
  /** Online PCs only, by device ID. */
  hosts: Readonly<Record<string, LiveHost>>;
}

export interface TokenSource {
  current(): Promise<string | null>;
  refresh(): Promise<string | null>;
}

const ACK_TIMEOUT_MS = 10_000;
const MODE_TIMEOUT_MS = 60_000;
const RETRY_AFTER_SERVER_DISCONNECT_MS = 3_000;

/**
 * The browser's one Socket.IO connection to the server. It signs in with viewer:hello, keeps the list
 * of online PCs up to date and passes every other event on to its listeners.
 */
export class RealtimeClient {
  readonly live = new Store<LiveState>({ connection: 'connecting', hosts: {} });
  private readonly listeners = new Map<string, Set<(payload: never) => void>>();
  /** One for each PC, by device ID. */
  private readonly loads = new Map<string, LoadWatch>();
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    private readonly tokens: TokenSource,
    url: string,
    private readonly socket: Socket = io(`${url}${REALTIME_NAMESPACE}`, { transports: ['websocket'], autoConnect: false, reconnectionDelayMax: 15_000 }),
  ) {}

  start(): void {
    this.stopped = false;
    this.socket.on('connect', () => void this.hello());
    this.socket.on('connect_error', () => this.patch({ connection: 'disconnected' }));
    this.socket.on('disconnect', (reason) => {
      this.patch({ connection: this.stopped ? 'disconnected' : 'connecting', hosts: {} });
      this.dispatch('closed', undefined);
      // Socket.IO reconnects by itself, except when the server closed the connection on purpose.
      if (reason === 'io server disconnect') this.reconnectLater();
    });
    this.socket.onAny((event: string, payload: unknown) => {
      this.track(event, payload);
      this.dispatch(event, payload);
    });
    this.socket.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    this.socket.disconnect();
    this.socket.removeAllListeners();
    this.socket.offAny();
  }

  /** Listens to a server event, or to "closed" when the connection is lost. Returns a function that stops listening. */
  on<T>(event: string, listener: (payload: T) => void): () => void {
    const set = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, set.add(listener as (payload: never) => void));
    return () => set.delete(listener as (payload: never) => void);
  }

  /** Sends an event and waits for the server's answer. Throws its error text when it is refused. */
  async send<T extends object = object>(event: string, payload: unknown): Promise<T> {
    if (!this.socket.connected) throw new Error('Not connected to the Ownstream server. Trying again in a moment.');
    let ack: RealtimeAck<T>;
    try {
      ack = (await this.socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, payload)) as RealtimeAck<T>;
    } catch {
      throw new Error('The server did not answer in time. Please try again.');
    }
    if (!ack.ok) throw new Error(ack.error);
    return ack;
  }

  /** Asks the PC to switch its mode, and resolves once the PC says it has switched. */
  async setMode(hostId: string, mode: AppMode): Promise<void> {
    if (this.live.get().hosts[hostId]?.mode === mode) return;
    let finish = (_error?: Error): void => undefined;
    const switched = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve());
    });
    const timer = setTimeout(() => finish(new Error('Your PC did not switch in time. Check that it is awake.')), MODE_TIMEOUT_MS);
    const stopListening = this.live.subscribe(() => {
      const host = this.live.get().hosts[hostId];
      if (!host) finish(new Error('Your PC went offline.'));
      else if (host.mode === mode) finish();
    });
    try {
      await Promise.all([switched, this.send(RealtimeEvent.ModeSet, { hostId, mode }).catch((error: Error) => finish(error))]);
    } finally {
      clearTimeout(timer);
      stopListening();
    }
  }

  private async hello(): Promise<void> {
    try {
      const { hosts } = await this.signIn();
      this.patch({ connection: 'connected', hosts: Object.fromEntries(hosts.map((h) => [h.hostId, { mode: h.mode, cpu: null, gpu: null, ram: null, full: [] }])) });
      this.dispatch('opened', undefined);
    } catch {
      if (this.stopped) return;
      this.patch({ connection: 'disconnected' });
      this.socket.disconnect();
      this.reconnectLater();
    }
  }

  private async signIn(): Promise<{ hosts: { hostId: string; mode: AppMode }[] }> {
    const token = await this.tokens.current();
    if (!token) throw new Error('Not signed in');
    try {
      return await this.send(RealtimeEvent.ViewerHello, { token });
    } catch {
      const fresh = await this.tokens.refresh();
      if (!fresh) throw new Error('Not signed in');
      return this.send(RealtimeEvent.ViewerHello, { token: fresh });
    }
  }

  private reconnectLater(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.socket.connect(), RETRY_AFTER_SERVER_DISCONNECT_MS);
  }

  private track(event: string, payload: unknown): void {
    const { hostId, ...rest } = (payload ?? {}) as { hostId?: string } & Partial<HostHeartbeatPayload>;
    if (!hostId) return;
    const { hosts } = this.live.get();
    if (event === RealtimeEvent.HostOffline) {
      const { [hostId]: _gone, ...others } = hosts;
      this.loads.delete(hostId);
      this.patch({ hosts: others });
    } else if (event === RealtimeEvent.HostOnline || event === RealtimeEvent.ModeChanged || event === RealtimeEvent.HostHeartbeat) {
      const current = hosts[hostId] ?? { mode: 'ai' as const, cpu: null, gpu: null, ram: null, full: [] };
      const host: LiveHost = { ...current, ...rest };
      if (event === RealtimeEvent.HostHeartbeat) {
        const watch = this.loads.get(hostId) ?? new LoadWatch();
        this.loads.set(hostId, watch);
        host.full = watch.next(host);
      }
      this.patch({ hosts: { ...hosts, [hostId]: host } });
    }
  }

  private patch(change: Partial<LiveState>): void {
    this.live.set((state) => ({ ...state, ...change }));
  }

  private dispatch(event: string, payload: unknown): void {
    this.listeners.get(event)?.forEach((listener) => listener(payload as never));
  }
}
