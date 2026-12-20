import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { RealtimeEvent } from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { ClusterBus } from '../cluster/cluster-bus.service';

/** One encrypted chat channel between one browser tab and one host. */
export interface RelayChannel {
  channelId: string;
  userId: string;
  hostId: string;
  hostSocketId: string;
  viewerSocketId: string;
}

export type RelayDirection = 'toHost' | 'toViewer';

/** Which way each relayed event may travel. Anything else is refused. */
export const RELAY_DIRECTIONS: Readonly<Record<string, RelayDirection>> = {
  [RealtimeEvent.ChatMsg]: 'toHost',
  [RealtimeEvent.AgentLogFetch]: 'toHost',
  [RealtimeEvent.ChatChunk]: 'toViewer',
  [RealtimeEvent.ChatDone]: 'toViewer',
  [RealtimeEvent.ChatError]: 'toViewer',
  [RealtimeEvent.AgentStep]: 'toViewer',
};

export const MAX_CHANNELS_PER_VIEWER = 10;

/**
 * Relay rule (Implementation Plan section 9.2): keeps channel ID -> user, host socket and browser
 * socket, and forwards encrypted payloads only between those two sockets. It never sees keys or text.
 *
 * Behind a load balancer the browser and the PC may be connected to different copies of the server. Every
 * copy therefore keeps the same table: opening and dropping a channel goes out over the cluster bus. The
 * channel is announced before the PC hears of it, over the same Redis connection, so the copy of the PC
 * knows the channel before the PC answers.
 */
@Injectable()
export class RelayService implements OnModuleInit {
  private readonly channels = new Map<string, RelayChannel>();

  constructor(@Optional() private readonly bus?: ClusterBus) {}

  onModuleInit(): void {
    this.bus?.on('relay.open', (data) => {
      const channel = readChannel(data);
      if (channel) this.channels.set(channel.channelId, channel);
    });
    this.bus?.on('relay.drop', (data) => {
      const { ids } = (data ?? {}) as { ids?: unknown };
      if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') this.channels.delete(id);
    });
  }

  /** Returns null when the browser tab already has too many open channels. */
  open(userId: string, hostId: string, hostSocketId: string, viewerSocketId: string): RelayChannel | null {
    const openForViewer = [...this.channels.values()].filter((c) => c.viewerSocketId === viewerSocketId).length;
    if (openForViewer >= MAX_CHANNELS_PER_VIEWER) return null;

    const channel = { channelId: randomUUID(), userId, hostId, hostSocketId, viewerSocketId };
    this.channels.set(channel.channelId, channel);
    this.bus?.publish('relay.open', channel);
    return channel;
  }

  /**
   * The channel, if senderSocketId is the side allowed to send in this direction.
   * Returns the socket ID to forward to, or null for an unknown channel or the wrong sender.
   */
  route(channelId: string, senderSocketId: string, direction: RelayDirection): { channel: RelayChannel; to: string } | null {
    const channel = this.channels.get(channelId);
    if (!channel) return null;
    if (direction === 'toHost' && channel.viewerSocketId === senderSocketId) {
      return { channel, to: channel.hostSocketId };
    }
    if (direction === 'toViewer' && channel.hostSocketId === senderSocketId) {
      return { channel, to: channel.viewerSocketId };
    }
    return null;
  }

  /** Drops every channel that uses this socket (either side disconnected). */
  dropForSocket(socketId: string): RelayChannel[] {
    return this.dropWhere((c) => c.hostSocketId === socketId || c.viewerSocketId === socketId);
  }

  /** Drops every channel of a host (it went offline, left AI mode or was unpaired). */
  dropForHost(hostId: string): RelayChannel[] {
    return this.dropWhere((c) => c.hostId === hostId);
  }

  get size(): number {
    return this.channels.size;
  }

  private dropWhere(match: (c: RelayChannel) => boolean): RelayChannel[] {
    const dropped: RelayChannel[] = [];
    for (const [id, channel] of this.channels) {
      if (match(channel)) {
        this.channels.delete(id);
        dropped.push(channel);
      }
    }
    if (dropped.length > 0) this.bus?.publish('relay.drop', { ids: dropped.map((c) => c.channelId) });
    return dropped;
  }
}

function readChannel(value: unknown): RelayChannel | null {
  const { channelId, userId, hostId, hostSocketId, viewerSocketId } = (value ?? {}) as Record<string, unknown>;
  const parts = [channelId, userId, hostId, hostSocketId, viewerSocketId];
  return parts.every((part) => typeof part === 'string') ? ({ channelId, userId, hostId, hostSocketId, viewerSocketId } as RelayChannel) : null;
}
