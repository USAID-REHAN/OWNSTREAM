import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { APP_MODES, AppMode } from '@ownstream/shared';
import type { Namespace, Socket } from 'socket.io';
import { ClusterBus } from '../cluster/cluster-bus.service';
import { RedisService } from '../cluster/redis.service';

export interface HostConnection {
  deviceId: string;
  userId: string;
  socketId: string;
  mode: AppMode;
  /** The copy of the server that holds the socket. */
  node: string;
  /** Only on that copy. Use emitToHost() to reach the host from anywhere. */
  socket?: Socket;
}

export type NewHostConnection = Pick<HostConnection, 'deviceId' | 'userId' | 'mode'> & { socket: Socket };

/** Every browser socket of a user joins this room, so presence events reach all their tabs. */
export const userRoom = (userId: string) => `user:${userId}`;
/** The socket of a host joins this room, so any copy of the server can send to it through the Redis adapter. */
export const hostRoom = (deviceId: string) => `host:${deviceId}`;

const REDIS_KEY = 'ownstream:hosts';

/**
 * The hosts that are connected, one socket per host.
 *
 * With one server copy this is a plain table in memory. Behind a load balancer the socket of a PC is held by
 * one copy, while the website's request may land on another. So the table is the same on every copy: each
 * change goes out over the cluster bus and is also kept in a Redis hash for copies that start later. Events
 * for a host go to its Socket.IO room, which the Redis adapter delivers on the copy that holds the socket.
 */
@Injectable()
export class HostRegistry implements OnModuleInit {
  private readonly logger = new Logger('HostRegistry');
  private readonly hosts = new Map<string, HostConnection>();
  private server: Namespace | null = null;

  constructor(
    @Optional() private readonly bus?: ClusterBus,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private get node(): string {
    return this.bus?.nodeId ?? 'local';
  }

  async onModuleInit(): Promise<void> {
    this.bus?.on('host.up', (data) => {
      const host = readHost(data);
      if (host && host.node !== this.node) this.hosts.set(host.deviceId, host);
    });
    this.bus?.on('host.down', (data) => {
      const { deviceId, socketId } = (data ?? {}) as Record<string, unknown>;
      if (typeof deviceId === 'string' && this.hosts.get(deviceId)?.socketId === socketId && !this.hosts.get(deviceId)?.socket) this.hosts.delete(deviceId);
    });
    this.bus?.on('host.mode', (data) => {
      const { deviceId, mode } = (data ?? {}) as Record<string, unknown>;
      const host = typeof deviceId === 'string' ? this.hosts.get(deviceId) : undefined;
      if (host && APP_MODES.includes(mode as AppMode)) host.mode = mode as AppMode;
    });
    const command = this.redis?.command;
    if (!command || !this.bus) return;
    try {
      // The first copy of a new cluster starts empty; a later copy learns the hosts of the others.
      if (!(await this.bus.othersAlive())) await command.del(REDIS_KEY);
      for (const raw of Object.values(await command.hgetall(REDIS_KEY))) {
        const host = readHost(safeJson(raw));
        if (host && !this.hosts.has(host.deviceId)) this.hosts.set(host.deviceId, host);
      }
    } catch (err) {
      this.logger.warn(`Could not load the connected hosts: ${(err as Error).message}`);
    }
  }

  attach(server: Namespace): void {
    this.server = server;
  }

  /** Registers a host socket of this copy. Returns the connection it replaced, if the host was already connected. */
  register({ deviceId, userId, mode, socket }: NewHostConnection): HostConnection | undefined {
    const previous = this.hosts.get(deviceId);
    const connection: HostConnection = { deviceId, userId, mode, socket, socketId: socket.id, node: this.node };
    this.hosts.set(deviceId, connection);
    void socket.join?.(hostRoom(deviceId));
    this.share('host.up', connection);
    return previous;
  }

  get(deviceId: string): HostConnection | undefined {
    return this.hosts.get(deviceId);
  }

  /** Removes the host only if socketId is still its current socket, so a replaced socket cannot remove the new one. */
  unregister(deviceId: string, socketId: string): HostConnection | undefined {
    const current = this.hosts.get(deviceId);
    if (!current || current.socketId !== socketId) return undefined;
    this.hosts.delete(deviceId);
    this.bus?.publish('host.down', { deviceId, socketId });
    void this.redis?.command
      ?.hget(REDIS_KEY, deviceId)
      .then((raw) => (readHost(safeJson(raw ?? ''))?.socketId === socketId ? this.redis?.command?.hdel(REDIS_KEY, deviceId) : undefined))
      .catch(() => undefined);
    return current;
  }

  setMode(deviceId: string, mode: AppMode): void {
    const current = this.hosts.get(deviceId);
    if (!current) return;
    current.mode = mode;
    this.bus?.publish('host.mode', { deviceId, mode });
    this.save(current);
  }

  onlineFor(userId: string): HostConnection[] {
    return [...this.hosts.values()].filter((h) => h.userId === userId);
  }

  /** False when the host is not connected to any copy of the server. */
  emitToHost(deviceId: string, event: string, payload: unknown): boolean {
    const host = this.hosts.get(deviceId);
    if (!host) return false;
    if (host.socket) host.socket.emit(event, payload);
    else if (this.server) this.server.to(hostRoom(deviceId)).emit(event, payload);
    else return false;
    return true;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  /** Closes the socket of a host, on whichever copy holds it. */
  disconnect(connection: Pick<HostConnection, 'socketId' | 'socket'>): void {
    if (connection.socket) connection.socket.disconnect(true);
    else this.server?.in(connection.socketId).disconnectSockets(true);
  }

  /** Closes every browser tab of a user (account deletion). */
  disconnectUser(userId: string): void {
    this.server?.in(userRoom(userId)).disconnectSockets(true);
  }

  emitToSocket(socketId: string, event: string, payload: unknown): boolean {
    const local = this.server?.sockets.get(socketId);
    if (local) {
      local.emit(event, payload);
      return true;
    }
    // Every socket is in a room named after its id, which the Redis adapter knows on all copies.
    if (!this.server || !this.redis?.enabled) return false;
    this.server.to(socketId).emit(event, payload);
    return true;
  }

  private share(topic: string, connection: HostConnection): void {
    this.bus?.publish(topic, withoutSocket(connection));
    this.save(connection);
  }

  private save(connection: HostConnection): void {
    this.redis?.command?.hset(REDIS_KEY, connection.deviceId, JSON.stringify(withoutSocket(connection))).catch(() => undefined);
  }
}

function withoutSocket({ deviceId, userId, socketId, mode, node }: HostConnection): Omit<HostConnection, 'socket'> {
  return { deviceId, userId, socketId, mode, node };
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readHost(value: unknown): HostConnection | null {
  const { deviceId, userId, socketId, mode, node } = (value ?? {}) as Record<string, unknown>;
  if ([deviceId, userId, socketId, node].some((part) => typeof part !== 'string') || !APP_MODES.includes(mode as AppMode)) return null;
  return { deviceId, userId, socketId, node, mode } as HostConnection;
}
