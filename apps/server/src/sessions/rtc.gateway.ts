import { SkipThrottle } from '@nestjs/throttler';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { REALTIME_NAMESPACE, RealtimeAck, RealtimeEvent, RtcDescriptionPayload, RtcIcePayload, RtcOfferToHostPayload } from '@ownstream/shared';
import type { Socket } from 'socket.io';
import { AuditService } from '../audit/audit.service';
import { Public } from '../auth/public.decorator';
import { HostRegistry } from '../realtime/host-registry.service';
import { ackFail, ackOk, hostIdentity, viewerIdentity } from '../realtime/socket-identity';
import { RtcSignallingService } from './rtc-signalling.service';
import { parseSessionId } from './sessions.gateway';

const MAX_SDP_LENGTH = 64 * 1024;
const MAX_CANDIDATE_LENGTH = 1024;

export function parseDescription(body: unknown): RtcDescriptionPayload | null {
  const id = parseSessionId(body);
  const sdp = (body as { sdp?: unknown } | null)?.sdp;
  if (!id || typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > MAX_SDP_LENGTH) return null;
  return { ...id, sdp };
}

export function parseIce(body: unknown): RtcIcePayload | null {
  const id = parseSessionId(body);
  const value = (body as { candidate?: unknown } | null)?.candidate as Record<string, unknown> | null | undefined;
  if (!id || typeof value !== 'object' || value === null) return null;
  const { candidate, sdpMid = null, sdpMLineIndex = null } = value;
  if (typeof candidate !== 'string' || candidate.length > MAX_CANDIDATE_LENGTH) return null;
  if (sdpMid !== null && (typeof sdpMid !== 'string' || sdpMid.length > 16)) return null;
  if (sdpMLineIndex !== null && (!Number.isInteger(sdpMLineIndex) || (sdpMLineIndex as number) < 0 || (sdpMLineIndex as number) > 64)) {
    return null;
  }
  return { ...id, candidate: { candidate, sdpMid: sdpMid as string | null, sdpMLineIndex: sdpMLineIndex as number | null } };
}

/**
 * WebRTC signalling for the built in stream (bonus module). The video itself never passes through
 * the server: it only forwards the connection offer, the answer and the ICE candidates between the
 * browser tab and the PC of one active session.
 */
@Public()
@SkipThrottle()
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class RtcGateway {
  constructor(
    private readonly signalling: RtcSignallingService,
    private readonly hosts: HostRegistry,
    private readonly audit: AuditService,
  ) {}

  @SubscribeMessage(RealtimeEvent.RtcOffer)
  async offer(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<RealtimeAck> {
    const viewer = viewerIdentity(client);
    if (!viewer) return ackFail('Only a signed-in browser can send rtc:offer');
    const payload = parseDescription(body);
    if (!payload) return ackFail('Invalid rtc:offer payload');

    const pair = await this.signalling.join(viewer.userId, payload.sessionId, client.id);
    if (!pair) {
      await this.audit.log(viewer.userId, `realtime.denied:${RealtimeEvent.RtcOffer}`, 'stream_session', payload.sessionId, null);
      return ackFail('Unknown session, or it is not active');
    }
    const offer: RtcOfferToHostPayload = { ...payload, iceServers: await this.signalling.iceServers() };
    return this.hosts.emitToHost(pair.hostDeviceId, RealtimeEvent.RtcOffer, offer) ? ackOk() : ackFail('Your PC is offline');
  }

  @SubscribeMessage(RealtimeEvent.RtcAnswer)
  answer(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): RealtimeAck {
    const host = hostIdentity(client);
    if (!host) return ackFail('Only a signed-in host can send rtc:answer');
    const payload = parseDescription(body);
    if (!payload) return ackFail('Invalid rtc:answer payload');
    const pair = this.signalling.forHost(payload.sessionId, host.deviceId);
    if (!pair) return ackFail('Unknown session');
    return this.hosts.emitToSocket(pair.viewerSocketId, RealtimeEvent.RtcAnswer, payload) ? ackOk() : ackFail('The browser tab is gone');
  }

  @SubscribeMessage(RealtimeEvent.RtcIce)
  ice(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): RealtimeAck {
    const payload = parseIce(body);
    if (!payload) return ackFail('Invalid rtc:ice payload');

    const host = hostIdentity(client);
    if (host) {
      const pair = this.signalling.forHost(payload.sessionId, host.deviceId);
      if (!pair) return ackFail('Unknown session');
      return this.hosts.emitToSocket(pair.viewerSocketId, RealtimeEvent.RtcIce, payload) ? ackOk() : ackFail('The browser tab is gone');
    }
    const pair = viewerIdentity(client) ? this.signalling.forViewer(payload.sessionId, client.id) : null;
    if (!pair) return ackFail('Unknown session');
    return this.hosts.emitToHost(pair.hostDeviceId, RealtimeEvent.RtcIce, payload) ? ackOk() : ackFail('Your PC is offline');
  }
}
