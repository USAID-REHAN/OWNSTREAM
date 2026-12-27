import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import type { IceServers } from '@ownstream/shared';
import type { Subscription } from 'rxjs';
import { ClusterBus } from '../cluster/cluster-bus.service';
import { SessionsService } from './sessions.service';

/** Which browser tab and which PC are talking about a session. */
export interface RtcPair {
  sessionId: string;
  userId: string;
  hostDeviceId: string;
  viewerSocketId: string;
}

/**
 * Remembers which browser tab is watching each active session, so rtc:answer and rtc:ice go only to
 * that tab. A new rtc:offer (for example after a page refresh) replaces the old tab.
 */
@Injectable()
export class RtcSignallingService implements OnModuleInit, OnModuleDestroy {
  private readonly pairs = new Map<string, RtcPair>();
  private subscription?: Subscription;

  constructor(
    private readonly sessions: SessionsService,
    @Optional() private readonly bus?: ClusterBus,
  ) {}

  onModuleInit(): void {
    this.subscription = this.sessions.events$.subscribe((event) => {
      if (event.kind !== 'ended') return;
      if (this.bus) this.bus.publish('rtc.unpair', { sessionId: event.sessionId });
      else this.pairs.delete(event.sessionId);
    });
    // The browser and the PC may be connected to different copies of the server: every copy knows the pairs.
    this.bus?.on('rtc.pair', (data) => {
      const { sessionId, userId, hostDeviceId, viewerSocketId } = (data ?? {}) as Record<string, unknown>;
      if ([sessionId, userId, hostDeviceId, viewerSocketId].every((part) => typeof part === 'string')) {
        this.pairs.set(sessionId as string, { sessionId, userId, hostDeviceId, viewerSocketId } as RtcPair);
      }
    });
    this.bus?.on('rtc.unpair', (data) => {
      const { sessionId } = (data ?? {}) as Record<string, unknown>;
      if (typeof sessionId === 'string') this.pairs.delete(sessionId);
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  iceServers(): Promise<IceServers> {
    return this.sessions.iceServers();
  }

  /** Ownership and the active status are read from the database for every offer. */
  async join(userId: string, sessionId: string, viewerSocketId: string): Promise<RtcPair | null> {
    const session = await this.sessions.findActive(userId, sessionId);
    if (!session) return null;
    const pair = { sessionId, userId, hostDeviceId: session.hostDeviceId, viewerSocketId };
    this.pairs.set(sessionId, pair);
    this.bus?.publish('rtc.pair', pair);
    return pair;
  }

  /** The pair, if this browser tab is the one watching the session. */
  forViewer(sessionId: string, socketId: string): RtcPair | null {
    const pair = this.pairs.get(sessionId);
    return pair?.viewerSocketId === socketId ? pair : null;
  }

  /** The pair, if the session runs on this PC. */
  forHost(sessionId: string, deviceId: string): RtcPair | null {
    const pair = this.pairs.get(sessionId);
    return pair?.hostDeviceId === deviceId ? pair : null;
  }
}
