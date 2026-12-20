import { AppMode, HostHeartbeatPayload, HostHelloPayload, REALTIME_NAMESPACE, RealtimeAck, RealtimeEvent } from '@ownstream/shared';
import { io, Socket } from 'socket.io-client';
import type { SystemStats } from './stats';

/** The only hello answer that means the token is gone for good. Any other error is worth another try. */
export const UNPAIRED_ERROR = 'Unknown or unpaired device';
export const NOT_CONNECTED = 'Not connected to the server';
export const NO_ANSWER = 'No answer from the server';

export type ConnectionStatus = 'stopped' | 'connecting' | 'connected' | 'waiting';

export interface ConnectionOptions {
  serverUrl: string;
  mode: () => AppMode;
  /** The session that went on while there was no connection. */
  sessionId: () => string | null;
  stats: () => Promise<SystemStats>;
  retryDelaysMs?: number[];
  connectTimeoutMs?: number;
  ackTimeoutMs?: number;
  heartbeatMs?: number;
  /** A connection that takes longer than this is reported as slow (the server is waking up). */
  slowAfterMs?: number;
}

export interface ConnectionEvents {
  onStatus: (status: ConnectionStatus) => void;
  onSlow: (slow: boolean) => void;
  /** Signed in. conversationIds is null when the server did not send a usable list. */
  onConnected: (hello: { deviceId: string; conversationIds: string[] | null }) => void;
  onDisconnected: () => void;
  onUnpaired: () => void;
  onEvent: (event: string, payload: unknown) => void;
}

/** A missed heartbeat can be bad luck; after this many in a row the connection is dead. */
const MAX_MISSED_HEARTBEATS = 3;

/**
 * The one connection the host opens to the server (Implementation Plan section 9.2). It always starts
 * from this PC, so no port has to be opened at home.
 * Socket.IO's own reconnecting is off: it would send messages from before the break ahead of host:hello,
 * and it does not reconnect when the server closes the connection.
 */
export class ServerConnection {
  private token = '';
  private socket: Socket | null = null;
  private signedIn = false;
  private pendingHello: Promise<void> | null = null;
  private status: ConnectionStatus = 'stopped';
  private failures = 0;
  private missedHeartbeats = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private slowTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly options: ConnectionOptions,
    private readonly events: ConnectionEvents,
  ) {}

  get connected(): boolean {
    return this.signedIn;
  }

  start(token: string): void {
    if (this.status !== 'stopped') return;
    this.token = token;
    this.failures = 0;
    this.connect();
  }

  stop(): void {
    this.clearTimers();
    this.setStatus('stopped');
    this.closeSocket();
  }

  /** Tries at once instead of waiting for the next retry, for example after the PC wakes from sleep. */
  wake(): void {
    if (this.status === 'waiting') {
      this.clearTimers();
      this.failures = 0;
      this.connect();
    } else if (this.signedIn) {
      void this.beat();
    }
  }

  /**
   * Sends an event and resolves with the server's answer. Never throws and never queues: while there is
   * no signed-in connection the answer is { ok: false }.
   */
  send(event: string, payload: unknown): Promise<RealtimeAck> {
    const socket = this.socket;
    if (!this.signedIn || !socket?.connected) {
      // The server may send work a moment before it answers the hello.
      if (this.pendingHello) return this.pendingHello.then(() => this.send(event, payload));
      return Promise.resolve({ ok: false, error: NOT_CONNECTED });
    }
    return this.emit(socket, event, payload);
  }

  private emit(socket: Socket, event: string, payload: unknown): Promise<RealtimeAck> {
    return new Promise((resolve) => {
      socket.timeout(this.options.ackTimeoutMs ?? 15_000).emit(event, payload, (err: Error | null, ack: unknown) => {
        if (err) resolve({ ok: false, error: socket.connected ? NO_ANSWER : NOT_CONNECTED });
        else resolve(readAck(ack));
      });
    });
  }

  private connect(): void {
    this.setStatus('connecting');
    const socket = io(this.options.serverUrl + REALTIME_NAMESPACE, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: this.options.connectTimeoutMs ?? 30_000,
    });
    this.socket = socket;
    this.slowTimer = setTimeout(() => this.events.onSlow(true), this.options.slowAfterMs ?? 5_000);

    socket.on('connect', () => {
      this.pendingHello = this.sayHello(socket).finally(() => {
        this.pendingHello = null;
      });
    });
    socket.on('connect_error', () => this.lost(socket));
    socket.on('disconnect', () => this.lost(socket));
    socket.onAny((event: string, payload: unknown) => {
      if (this.socket === socket) this.events.onEvent(event, payload);
    });
  }

  private async sayHello(socket: Socket): Promise<void> {
    const hello: HostHelloPayload = { token: this.token, mode: this.options.mode(), sessionId: this.options.sessionId() ?? undefined };
    const ack = await this.emit(socket, RealtimeEvent.HostHello, hello);
    if (this.socket !== socket) return;
    if (!ack.ok) {
      if (ack.error === UNPAIRED_ERROR) {
        this.stop();
        this.events.onUnpaired();
      } else {
        this.lost(socket);
      }
      return;
    }
    this.signedIn = true;
    this.failures = 0;
    this.missedHeartbeats = 0;
    this.clearTimers();
    this.setStatus('connected');
    this.events.onConnected(readHello(ack));
    this.heartbeatTimer = setInterval(() => void this.beat(), this.options.heartbeatMs ?? 10_000);
    void this.beat();
  }

  private async beat(): Promise<void> {
    const socket = this.socket;
    const stats = await this.options.stats().catch(() => null);
    if (!stats || !socket || this.socket !== socket || !this.signedIn) return;
    // The mode is read last: a heartbeat with an old mode would undo a mode change on the server.
    const payload: HostHeartbeatPayload = { ...stats, mode: this.options.mode() };
    const ack = await this.emit(socket, RealtimeEvent.HostHeartbeat, payload);
    if (this.socket !== socket) return;
    this.missedHeartbeats = ack.ok ? 0 : this.missedHeartbeats + 1;
    if (this.missedHeartbeats >= MAX_MISSED_HEARTBEATS) this.lost(socket);
  }

  /** The connection failed, closed or went silent: tell the app and try again after a growing wait. */
  private lost(socket: Socket): void {
    if (this.socket !== socket || this.status === 'stopped') return;
    this.clearTimers();
    const delays = this.options.retryDelaysMs ?? [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];
    const delay = delays[Math.min(this.failures++, delays.length - 1)];
    this.setStatus('waiting');
    this.retryTimer = setTimeout(() => this.connect(), delay);
    this.closeSocket();
  }

  private closeSocket(): void {
    const socket = this.socket;
    const wasSignedIn = this.signedIn;
    this.socket = null;
    this.signedIn = false;
    this.missedHeartbeats = 0;
    socket?.offAny();
    socket?.disconnect();
    if (wasSignedIn) this.events.onDisconnected();
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.slowTimer) clearTimeout(this.slowTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.retryTimer = this.slowTimer = this.heartbeatTimer = null;
    this.events.onSlow(false);
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.events.onStatus(status);
  }
}

function readAck(value: unknown): RealtimeAck {
  if (typeof value === 'object' && value !== null && 'ok' in value) {
    if (value.ok === true) return value as RealtimeAck;
    if ('error' in value && typeof value.error === 'string') return { ok: false, error: value.error };
  }
  return { ok: false, error: 'The server sent an answer this app does not understand' };
}

function readHello(ack: object): { deviceId: string; conversationIds: string[] | null } {
  const { deviceId, conversationIds } = ack as { deviceId?: unknown; conversationIds?: unknown };
  const usable = Array.isArray(conversationIds) && conversationIds.every((id): id is string => typeof id === 'string');
  return { deviceId: String(deviceId ?? ''), conversationIds: usable ? conversationIds : null };
}
