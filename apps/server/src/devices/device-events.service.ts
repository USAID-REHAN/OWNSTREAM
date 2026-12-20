import { Injectable } from '@nestjs/common';
import type { AppMode } from '@ownstream/shared';
import { Observable, Subject } from 'rxjs';

export interface DeviceRevokedEvent {
  deviceId: string;
  userId: string;
}

export interface HostOfflineEvent {
  deviceId: string;
  userId: string;
}

export interface HostOnlineEvent extends HostOfflineEvent {
  /** The session the PC kept running while it was away, if there is one. */
  sessionId: string | null;
}

export interface HostModeEvent extends HostOfflineEvent {
  mode: AppMode;
}

/**
 * In-process device events.
 * - revoked$: the realtime gateway disconnects the host's live socket as soon as it is unpaired.
 * - accountDeleted$: the gateway disconnects the user's PCs and open browser tabs.
 * - hostMode$: a connected host switched between AI and Play mode.
 * - hostOffline$: a host stopped sending heartbeats or disconnected (the Telegram alerts use this).
 */
@Injectable()
export class DeviceEvents {
  private readonly revoked = new Subject<DeviceRevokedEvent>();
  private readonly offline = new Subject<HostOfflineEvent>();
  private readonly online = new Subject<HostOnlineEvent>();
  private readonly accounts = new Subject<{ userId: string }>();
  private readonly modes = new Subject<HostModeEvent>();

  readonly revoked$: Observable<DeviceRevokedEvent> = this.revoked.asObservable();
  readonly hostOffline$: Observable<HostOfflineEvent> = this.offline.asObservable();
  /** A host signed in on the realtime gateway. */
  readonly hostOnline$: Observable<HostOnlineEvent> = this.online.asObservable();

  readonly accountDeleted$: Observable<{ userId: string }> = this.accounts.asObservable();
  readonly hostMode$: Observable<HostModeEvent> = this.modes.asObservable();

  accountDeleted(userId: string): void {
    this.accounts.next({ userId });
  }

  hostChangedMode(event: HostModeEvent): void {
    this.modes.next(event);
  }

  hostCameOnline(event: HostOnlineEvent): void {
    this.online.next(event);
  }

  deviceRevoked(event: DeviceRevokedEvent): void {
    this.revoked.next(event);
  }

  hostWentOffline(event: HostOfflineEvent): void {
    this.offline.next(event);
  }
}
