import { RealtimeEvent } from '@ownstream/shared';
import { Subject } from 'rxjs';
import type { Socket } from 'socket.io';
import { AuditService } from '../audit/audit.service';
import { HostRegistry } from '../realtime/host-registry.service';
import type { SocketIdentity } from '../realtime/socket-identity';
import { parseDescription, parseIce, RtcGateway } from './rtc.gateway';
import { RtcSignallingService } from './rtc-signalling.service';
import type { SessionEvent, SessionsService } from './sessions.service';

const SESSION = '33333333-3333-4333-8333-333333333333';
const HOST = '11111111-1111-4111-8111-111111111111';
const sdp = 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n';
const ice = { sessionId: SESSION, candidate: { candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 } };

const socket = (id: string, identity?: SocketIdentity) => ({ id, data: { identity } }) as unknown as Socket;

describe('RtcGateway', () => {
  const viewer = socket('tab-1', { kind: 'viewer', userId: 'user-1' });
  const host = socket('host-1', { kind: 'host', deviceId: HOST, userId: 'user-1' });
  let toHost: jest.SpyInstance;
  let toSocket: jest.SpyInstance;
  let events: Subject<SessionEvent>;
  let audit: { log: jest.Mock };
  let gateway: RtcGateway;
  let signalling: RtcSignallingService;

  beforeEach(() => {
    const registry = new HostRegistry();
    toHost = jest.spyOn(registry, 'emitToHost').mockReturnValue(true);
    toSocket = jest.spyOn(registry, 'emitToSocket').mockReturnValue(true);
    events = new Subject();
    const sessions = {
      iceServers: async () => [{ urls: 'stun:stun.example.com' }],
      events$: events,
      findActive: jest.fn(async (userId: string, id: string) => (userId === 'user-1' && id === SESSION ? { id, hostDeviceId: HOST } : null)),
    };
    audit = { log: jest.fn(async () => undefined) };
    signalling = new RtcSignallingService(sessions as unknown as SessionsService);
    signalling.onModuleInit();
    gateway = new RtcGateway(signalling, registry, audit as unknown as AuditService);
  });

  afterEach(() => signalling.onModuleDestroy());

  it('carries the offer, the answer and the candidates between one tab and the PC', async () => {
    expect(await gateway.offer(viewer, { sessionId: SESSION, sdp })).toEqual({ ok: true });
    expect(toHost).toHaveBeenCalledWith(HOST, RealtimeEvent.RtcOffer, { sessionId: SESSION, sdp, iceServers: [{ urls: 'stun:stun.example.com' }] });

    expect(gateway.answer(host, { sessionId: SESSION, sdp })).toEqual({ ok: true });
    expect(toSocket).toHaveBeenCalledWith('tab-1', RealtimeEvent.RtcAnswer, { sessionId: SESSION, sdp });

    expect(gateway.ice(viewer, ice)).toEqual({ ok: true });
    expect(toHost).toHaveBeenLastCalledWith(HOST, RealtimeEvent.RtcIce, ice);
    expect(gateway.ice(host, ice)).toEqual({ ok: true });
    expect(toSocket).toHaveBeenLastCalledWith('tab-1', RealtimeEvent.RtcIce, ice);
  });

  it("refuses another user's session and writes it to the audit log", async () => {
    const other = socket('tab-2', { kind: 'viewer', userId: 'user-2' });
    expect(await gateway.offer(other, { sessionId: SESSION, sdp })).toMatchObject({ ok: false });
    expect(audit.log).toHaveBeenCalledWith('user-2', 'realtime.denied:rtc:offer', 'stream_session', SESSION, null);
    expect(toHost).not.toHaveBeenCalled();
  });

  it('refuses other tabs, other PCs and sockets that did not sign in', async () => {
    await gateway.offer(viewer, { sessionId: SESSION, sdp });
    toHost.mockClear();

    expect(gateway.ice(socket('tab-9', { kind: 'viewer', userId: 'user-1' }), ice)).toMatchObject({ ok: false });
    expect(gateway.ice(socket('x'), ice)).toMatchObject({ ok: false });
    expect(gateway.answer(socket('h2', { kind: 'host', deviceId: 'other', userId: 'user-1' }), { sessionId: SESSION, sdp })).toMatchObject({ ok: false });
    expect(await gateway.offer(host, { sessionId: SESSION, sdp })).toMatchObject({ ok: false });
    expect(toHost).not.toHaveBeenCalled();
    expect(toSocket).not.toHaveBeenCalled();
  });

  it('forgets the tab when the session ends', async () => {
    await gateway.offer(viewer, { sessionId: SESSION, sdp });
    events.next({ kind: 'ended', sessionId: SESSION } as SessionEvent);
    expect(gateway.answer(host, { sessionId: SESSION, sdp })).toMatchObject({ ok: false });
  });

  it('checks the payloads', () => {
    expect(parseDescription({ sessionId: SESSION, sdp, extra: 1 })).toEqual({ sessionId: SESSION, sdp });
    expect(parseDescription({ sessionId: 'nope', sdp })).toBeNull();
    expect(parseDescription({ sessionId: SESSION, sdp: 'hello' })).toBeNull();
    expect(parseDescription({ sessionId: SESSION, sdp: `v=0${'a'.repeat(70_000)}` })).toBeNull();
    expect(parseIce(ice)).toEqual(ice);
    expect(parseIce({ sessionId: SESSION, candidate: 'text' })).toBeNull();
    expect(parseIce({ sessionId: SESSION, candidate: { candidate: 'a', sdpMLineIndex: -1 } })).toBeNull();
  });
});
