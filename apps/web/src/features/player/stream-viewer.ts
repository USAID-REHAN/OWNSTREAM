import {
  CONTROL_CHANNEL,
  DEFAULT_QUALITY,
  IceServers,
  InputMessage,
  MOVES_CHANNEL,
  parseHostMessage,
  PING_EVERY_MS,
  RealtimeEvent,
  RtcDescriptionPayload,
  RtcIcePayload,
  Shown,
  StreamQuality,
  ViewerMessage,
} from '@ownstream/shared';
import { Store } from '@/lib/store';
import type { RealtimeClient } from '@/realtime/realtime-client';
import { readStats, StatsSample } from './stream-stats';

export interface StreamState {
  status: 'connecting' | 'playing' | 'reconnecting' | 'failed';
  error: string | null;
  stream: MediaStream | null;
  hasSound: boolean;
  fps: number | null;
  mbps: number | null;
  /** Time for a message to the PC and back. */
  delayMs: number | null;
  /** The two computers could not reach each other directly, so a relay server carries the encrypted video. */
  relayed: boolean;
  /** What the PC sends. Null until it said so. */
  shown: Shown | null;
  /** Set when the PC is short of memory. */
  freeGb: number | null;
}

const CONNECT_TIMEOUT_MS = 20_000;
/** A short break in the network often repairs itself. */
const REPAIR_MS = 4_000;
const MAX_ATTEMPTS = 3;
const NOTHING_YET = { stream: null, hasSound: false, fps: null, mbps: null, delayMs: null, relayed: false, shown: null, freeGb: null };

/**
 * The browser's end of a built in stream. Asks the PC for video and sound over WebRTC and sends input
 * back. When the connection breaks it starts a new one, until close() is called.
 */
export class StreamViewer {
  readonly state = new Store<StreamState>({ status: 'connecting', error: null, ...NOTHING_YET });
  private pc: RTCPeerConnection | null = null;
  private control: RTCDataChannel | null = null;
  private moves: RTCDataChannel | null = null;
  private quality: StreamQuality | null = null;
  private attempts = 0;
  private closed = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private lastSample: StatsSample | null = null;
  private stopListening: (() => void)[] = [];

  constructor(
    private readonly realtime: RealtimeClient,
    private readonly sessionId: string,
    private readonly getIceServers: () => Promise<IceServers>,
  ) {}

  start(): void {
    this.closed = false;
    this.attempts = 0;
    void this.connect('connecting');
  }

  /** Tries again after it gave up. */
  retry(): void {
    this.start();
  }

  close(): void {
    this.closed = true;
    this.disconnect();
  }

  sendInput(message: InputMessage): void {
    this.send(message.type === 'mouse_move' ? this.moves : this.control, message);
  }

  /** Any input makes the PC bring the game to the front again. This one does nothing else. */
  bringBack(): void {
    this.sendInput({ type: 'wheel', dy: 0 });
  }

  /** Asks for another picture size, frame rate or bitrate while the stream runs. Null is the automatic quality. */
  setQuality(quality: StreamQuality | null): void {
    const { width, height, frameRate, bitrateKbps } = quality ?? DEFAULT_QUALITY;
    this.quality = { width, height, frameRate, bitrateKbps };
    this.sendQuality();
  }

  private async connect(status: 'connecting' | 'reconnecting'): Promise<void> {
    this.disconnect();
    this.attempts += 1;
    this.patch({ status, error: null, ...NOTHING_YET });
    let pc: RTCPeerConnection | null = null;
    /** False once this connection was replaced by a newer one, or the page was left. */
    const current = () => pc !== null && this.pc === pc;
    try {
      const iceServers = await this.getIceServers();
      if (this.closed || this.pc) return;
      pc = this.pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
      this.listen(pc);

      await pc.setLocalDescription({ type: 'offer', sdp: withStereo((await pc.createOffer()).sdp ?? '') });
      if (!current()) return;
      await this.realtime.send(RealtimeEvent.RtcOffer, { sessionId: this.sessionId, sdp: pc.localDescription!.sdp });
    } catch (error) {
      if (!this.closed && (pc === null || current())) this.fail(error instanceof Error ? error.message : 'The stream could not be started.');
    }
  }

  private listen(pc: RTCPeerConnection): void {
    const send = (candidate: RTCIceCandidate) =>
      // A candidate that gets lost is not an error: there are usually several.
      void this.realtime.send(RealtimeEvent.RtcIce, { sessionId: this.sessionId, candidate: candidate.toJSON() }).catch(() => undefined);
    // The server accepts candidates only after the offer, and addIceCandidate() only works after the answer.
    const ownCandidates: RTCIceCandidate[] = [];
    const theirCandidates: RTCIceCandidateInit[] = [];
    let answered = false;

    const video = pc.addTransceiver('video', { direction: 'recvonly' });
    preferH264(video);
    const audio = pc.addTransceiver('audio', { direction: 'recvonly' });
    // Show every picture as soon as it arrives. A film would rather wait and be smooth.
    for (const { receiver } of [video, audio]) (receiver as { jitterBufferTarget?: number | null }).jitterBufferTarget = 0;

    this.control = pc.createDataChannel(CONTROL_CHANNEL);
    this.moves = pc.createDataChannel(MOVES_CHANNEL, { ordered: false, maxRetransmits: 0 });
    this.control.onopen = () => {
      this.timers.push(setInterval(() => this.everySecond(pc), PING_EVERY_MS));
      this.sendQuality();
    };
    this.control.onmessage = ({ data }) => {
      const message = parseHostMessage(data);
      if (message?.type === 'pong') this.patch({ delayMs: Math.round(performance.now() - message.t) });
      if (message?.type === 'shown') this.patch({ shown: message.what, freeGb: message.freeGb ?? null });
    };

    const stream = new MediaStream();
    pc.ontrack = ({ track }) => {
      stream.addTrack(track);
      const update = () => this.pc === pc && this.patch({ stream, hasSound: stream.getAudioTracks().some((t) => !t.muted) });
      track.onmute = track.onunmute = update;
      update();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate?.candidate) return;
      if (answered) send(candidate);
      else ownCandidates.push(candidate);
    };
    pc.onconnectionstatechange = () => this.connectionChanged(pc);

    this.stopListening = [
      this.realtime.on<RtcDescriptionPayload>(RealtimeEvent.RtcAnswer, ({ sessionId, sdp }) => {
        if (sessionId !== this.sessionId || answered) return;
        answered = true;
        pc.setRemoteDescription({ type: 'answer', sdp }).then(
          () => {
            ownCandidates.forEach(send);
            theirCandidates.forEach((candidate) => void pc.addIceCandidate(candidate).catch(() => undefined));
          },
          () => this.fail('Your PC answered with a connection this browser does not understand.'),
        );
      }),
      this.realtime.on<RtcIcePayload>(RealtimeEvent.RtcIce, ({ sessionId, candidate }) => {
        if (sessionId !== this.sessionId) return;
        if (pc.remoteDescription) void pc.addIceCandidate(candidate).catch(() => undefined);
        else theirCandidates.push(candidate);
      }),
    ];
    this.timers.push(
      setTimeout(() => {
        if (pc.connectionState !== 'connected') this.tryAgain('Your PC and this browser could not reach each other. A strict network, such as one at work or a campus, can block the video.');
      }, CONNECT_TIMEOUT_MS),
    );
  }

  private connectionChanged(pc: RTCPeerConnection): void {
    if (this.pc !== pc) return;
    if (pc.connectionState === 'connected') {
      this.attempts = 0;
      this.patch({ status: 'playing', error: null });
    } else if (pc.connectionState === 'failed') {
      this.tryAgain('The connection to your PC was lost.');
    } else if (pc.connectionState === 'disconnected') {
      this.patch({ status: 'reconnecting' });
      this.timers.push(
        setTimeout(() => {
          if (this.pc === pc && pc.connectionState === 'disconnected') this.tryAgain('The connection to your PC was lost.');
        }, REPAIR_MS),
      );
    }
  }

  private tryAgain(reason: string): void {
    if (this.closed) return;
    if (this.attempts >= MAX_ATTEMPTS) this.fail(reason);
    else void this.connect('reconnecting');
  }

  private fail(error: string): void {
    this.disconnect();
    this.patch({ status: 'failed', error, ...NOTHING_YET });
  }

  private everySecond(pc: RTCPeerConnection): void {
    this.send(this.control, { type: 'ping', t: performance.now() });
    void pc.getStats().then((report) => {
      if (this.pc !== pc) return;
      const { fps, mbps, relayed, sample } = readStats(report, this.lastSample);
      this.lastSample = sample;
      this.patch({ fps, mbps, relayed });
    });
  }

  private sendQuality(): void {
    if (this.quality) this.send(this.control, { type: 'quality', ...this.quality });
  }

  private send(channel: RTCDataChannel | null, message: ViewerMessage): void {
    if (channel?.readyState === 'open') channel.send(JSON.stringify(message));
  }

  private disconnect(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.stopListening.forEach((stop) => stop());
    this.stopListening = [];
    const { pc } = this;
    this.pc = this.control = this.moves = this.lastSample = null;
    pc?.close();
  }

  private patch(change: Partial<StreamState>): void {
    this.state.set((state) => ({ ...state, ...change }));
  }
}

/** Graphics cards encode and decode H.264 in hardware, which keeps the delay low. The others stay possible. */
function preferH264(transceiver: RTCRtpTransceiver): void {
  const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs;
  if (!codecs) return;
  const isH264 = (codec: { mimeType: string }) => codec.mimeType.toLowerCase() === 'video/h264';
  transceiver.setCodecPreferences([...codecs.filter(isH264), ...codecs.filter((codec) => !isH264(codec))]);
}

/** Browsers ask for one sound channel unless the Opus line of the offer says otherwise. */
export function withStereo(sdp: string): string {
  const opus = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp)?.[1];
  return opus ? sdp.replace(new RegExp(`(a=fmtp:${opus} [^\\r\\n]*)`), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=192000') : sdp;
}
