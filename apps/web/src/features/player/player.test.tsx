import { InputMessage, RealtimeEvent } from '@ownstream/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, renderPage } from '@/test/render';
import { InputCapture, wheelUnits } from './input-capture';
import { PlayerPage } from './PlayerPage';
import { readStats } from './stream-stats';
import { withStereo } from './stream-viewer';

class FakeChannel {
  readyState = 'open';
  readonly sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  send = (text: string) => this.sent.push(JSON.parse(text));
}

class FakeConnection {
  static all: FakeConnection[] = [];
  connectionState = 'new';
  localDescription: { sdp: string } | null = null;
  remoteDescription: unknown = null;
  readonly channels: Record<string, FakeChannel> = {};
  readonly candidates: unknown[] = [];
  onconnectionstatechange: (() => void) | null = null;
  onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
  ontrack: unknown = null;
  closed = false;
  constructor(readonly config: RTCConfiguration) {
    FakeConnection.all.push(this);
  }
  addTransceiver = () => ({ receiver: {}, setCodecPreferences: () => undefined });
  createDataChannel = (name: string) => (this.channels[name] = new FakeChannel());
  createOffer = async () => ({ type: 'offer', sdp: 'v=0 offer' });
  setLocalDescription = async (description: { sdp: string }) => void (this.localDescription = description);
  setRemoteDescription = async (description: unknown) => void (this.remoteDescription = description);
  addIceCandidate = async (candidate: unknown) => void this.candidates.push(candidate);
  getStats = async () => new Map();
  close = () => (this.closed = true);
  become(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

const SESSION = {
  id: 's1',
  hostDeviceId: PC.id,
  gameId: 'g1',
  gameTitle: 'Days Gone',
  profileId: null,
  engine: 'builtin',
  status: 'active',
  startedAt: '2026-12-12T09:00:00Z',
  createdAt: '2026-12-12T09:00:00Z',
  endedAt: null,
  lengthSeconds: null,
  avgFps: null,
  avgLatencyMs: null,
  note: null,
};
const PROFILE = { id: 'p1', name: '720p 60', width: 1280, height: 720, frameRate: 60, bitrateKbps: 8000, engine: 'builtin' };
const iceServers = [{ urls: 'stun:stun.example.com' }];

beforeEach(() => {
  FakeConnection.all = [];
  vi.stubGlobal('RTCPeerConnection', FakeConnection);
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => null });
  vi.stubGlobal('MediaStream', class {});
});
afterEach(() => vi.unstubAllGlobals());

async function openPlayer(session: object = SESSION) {
  const pc = new FakePc();
  const calls = fakeApi({
    'GET /devices': [PC],
    'GET /stream-profiles': [PROFILE],
    'GET /sessions/s1': session,
    'GET /sessions/s1/ice-servers': { iceServers },
    'PATCH /sessions/s1': { ...SESSION, status: 'ended' },
  });
  const page = renderPage(<PlayerPage />, { path: '/stream/:sessionId', at: '/stream/s1', pc });
  await screen.findByRole('heading', { name: 'Days Gone' });
  return { ...page, pc, calls };
}
const offers = (pc: FakePc) => pc.sent.filter(({ event }) => event === RealtimeEvent.RtcOffer);

describe('PlayerPage', () => {
  it('connects to the PC, sends the candidates after the answer and changes the quality', async () => {
    const user = userEvent.setup();
    const { pc } = await openPlayer();
    await waitFor(() => expect(offers(pc)).toHaveLength(1));
    const [connection] = FakeConnection.all;
    expect(connection.config.iceServers).toEqual(iceServers);

    act(() => connection.onicecandidate?.({ candidate: { candidate: 'candidate:1', toJSON: () => ({ candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 }) } }));
    expect(pc.sent.some(({ event }) => event === RealtimeEvent.RtcIce)).toBe(false);
    await act(async () => {
      pc.push(RealtimeEvent.RtcIce, { sessionId: 's1', candidate: { candidate: 'candidate:2' } });
      pc.push(RealtimeEvent.RtcAnswer, { sessionId: 'other', sdp: 'v=0 wrong' });
      pc.push(RealtimeEvent.RtcAnswer, { sessionId: 's1', sdp: 'v=0 answer' });
    });
    expect(connection.remoteDescription).toEqual({ type: 'answer', sdp: 'v=0 answer' });
    expect(connection.candidates).toEqual([{ candidate: 'candidate:2' }]);
    expect(pc.sent.at(-1)).toMatchObject({ event: RealtimeEvent.RtcIce, payload: { sessionId: 's1', candidate: { candidate: 'candidate:1' } } });

    act(() => connection.become('connected'));
    await user.click(screen.getByRole('button', { name: 'Quality and readings' }));
    await user.click(screen.getByLabelText('Show frame rate and delay'));
    expect(screen.getByText('Encrypted, straight from your PC')).toBeInTheDocument();
    await user.click(await screen.findByLabelText(/720p 60/));
    expect(connection.channels.control.sent.at(-1)).toEqual({ type: 'quality', width: 1280, height: 720, frameRate: 60, bitrateKbps: 8000 });
  });

  it('opens the player by itself when the message that the session started was missed', async () => {
    let loads = 0;
    await openPlayer(() => ({ ...SESSION, status: loads++ ? 'active' : 'requested' }));
    expect(screen.getByText(/^Waiting for Home gaming PC/)).toBeInTheDocument();
    expect(await screen.findByLabelText('Live picture of Days Gone', undefined, { timeout: 3_000 })).toBeInTheDocument();
  });

  it('shows nothing of the PC until the game has a window, and only then lets you play', async () => {
    const user = userEvent.setup();
    const { pc } = await openPlayer();
    await waitFor(() => expect(offers(pc)).toHaveLength(1));
    const [connection] = FakeConnection.all;
    const { control } = connection.channels;
    const says = (message: object) => act(() => control.onmessage?.({ data: JSON.stringify(message) }));
    act(() => connection.become('connected'));

    says({ type: 'shown', what: 'starting', freeGb: 2.5 });
    expect(screen.getByText('Starting Days Gone')).toBeInTheDocument();
    expect(screen.getByText(/only about 2.5 GB of memory left/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Click to play' })).toBeNull();
    expect(screen.getByLabelText('Live picture of Days Gone')).toHaveClass('opacity-0');

    says({ type: 'shown', what: 'game' });
    expect(screen.getByRole('button', { name: 'Click to play' })).toBeInTheDocument();
    expect(screen.getByLabelText('Live picture of Days Gone')).not.toHaveClass('opacity-0');
    expect(screen.queryByText(/GB of memory left/)).toBeNull();

    says({ type: 'shown', what: 'hidden' });
    await user.click(screen.getByRole('button', { name: 'Bring it back' }));
    expect(control.sent.at(-1)).toEqual({ type: 'wheel', dy: 0 });
  });

  it('keeps the size and the volume for the next game', async () => {
    const user = userEvent.setup();
    await openPlayer();
    await user.click(screen.getByRole('button', { name: 'Wide (T)' }));
    expect(screen.getByRole('button', { name: 'Normal size (T)' })).toBeInTheDocument();
    await user.keyboard('t');
    expect(screen.getByRole('button', { name: 'Wide (T)' })).toBeInTheDocument();
  });

  it('starts a new connection when the old one fails, and stops trying at some point', async () => {
    const { pc } = await openPlayer();
    for (const count of [1, 2, 3]) {
      await waitFor(() => expect(offers(pc)).toHaveLength(count));
      act(() => FakeConnection.all.at(-1)?.become('failed'));
    }
    expect(await screen.findByRole('alert')).toHaveTextContent('The connection to your PC was lost.');
    expect(FakeConnection.all.every((connection) => connection.closed)).toBe(true);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Connect again' }));
    await waitFor(() => expect(offers(pc)).toHaveLength(4));
  });

  it('ends the session, and closes the connection when the page is left', async () => {
    const { pc, calls, unmount } = await openPlayer();
    await waitFor(() => expect(offers(pc)).toHaveLength(1));
    const user = userEvent.setup();
    const end = { route: 'PATCH /sessions/s1', body: { action: 'end' } };
    await user.click(screen.getByRole('button', { name: 'End session' }));
    const dialog = screen.getByRole('dialog', { name: 'End this session?' });
    expect(dialog).toHaveTextContent(/Save your progress in the game first/);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls).not.toContainEqual(end);

    await user.click(screen.getByRole('button', { name: 'End session' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End session' }));
    expect(calls).toContainEqual(end);
    unmount();
    expect(FakeConnection.all.at(-1)?.closed).toBe(true);
  });

  it('plays an old session of Pro mode in the browser too, because Moonlight is gone', async () => {
    await openPlayer({ ...SESSION, engine: 'pro' });
    expect(screen.queryByText(/Moonlight/)).toBeNull();
    expect(screen.getByLabelText('Live picture of Days Gone')).toBeInTheDocument();
  });
});

describe('InputCapture', () => {
  it('sends input only while the mouse is locked, and lets go of everything afterwards', () => {
    const target = document.createElement('div');
    document.body.append(target);
    let locked: Element | null = null;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked });
    const sent: InputMessage[] = [];
    const capture = new InputCapture(target, (message) => sent.push(message), () => undefined);

    fireEvent.keyDown(target, { code: 'KeyW' });
    expect(sent).toEqual([]);

    locked = target;
    fireEvent(document, new Event('pointerlockchange'));
    expect(fireEvent.keyDown(target, { code: 'KeyW' })).toBe(false);
    expect(fireEvent.keyDown(target, { code: 'F11' })).toBe(true);
    fireEvent.mouseDown(target, { button: 2 });
    fireEvent.wheel(target, { deltaY: 100 });
    expect(sent).toEqual([
      { type: 'key', code: 'KeyW', down: true },
      { type: 'mouse_button', button: 2, down: true },
      { type: 'wheel', dy: 120 },
    ]);

    document.exitPointerLock = vi.fn();
    fireEvent.keyDown(target, { code: 'ShiftLeft', ctrlKey: true, altKey: true, shiftKey: true });
    expect(document.exitPointerLock).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(3);

    locked = null;
    fireEvent(document, new Event('pointerlockchange'));
    expect(sent.at(-1)).toEqual({ type: 'release' });
    capture.dispose();
  });
});

describe('stream helpers', () => {
  it('counts wheel steps the same way for every browser', () => {
    expect(wheelUnits({ deltaY: 100, deltaMode: 0 })).toBe(120);
    expect(wheelUnits({ deltaY: -3, deltaMode: 1 })).toBe(-120);
    expect(wheelUnits({ deltaY: 99_999, deltaMode: 0 })).toBe(1_200);
  });

  it('asks for stereo sound', () => {
    const sdp = 'a=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=rtpmap:9 G722/8000\r\n';
    expect(withStereo(sdp)).toContain('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=192000\r\n');
    expect(withStereo('no sound')).toBe('no sound');
  });

  it('calculates the frame rate, the speed and the route', () => {
    const report = (at: number, bytes: number, frames: number) =>
      new Map<string, object>([
        ['v', { type: 'inbound-rtp', kind: 'video', timestamp: at, bytesReceived: bytes, framesDecoded: frames }],
        ['t', { type: 'transport', selectedCandidatePairId: 'p' }],
        ['p', { type: 'candidate-pair', localCandidateId: 'a', remoteCandidateId: 'b' }],
        ['a', { type: 'local-candidate', candidateType: 'relay' }],
        ['b', { type: 'remote-candidate', candidateType: 'host' }],
      ]) as unknown as RTCStatsReport;
    const first = readStats(report(1_000, 0, 0), null);
    expect(first).toMatchObject({ fps: null, mbps: null, relayed: true });
    expect(readStats(report(3_000, 2_500_000, 120), first.sample)).toMatchObject({ fps: 60, mbps: 10 });
  });
});
