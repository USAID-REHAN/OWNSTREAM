// Runs in a hidden window, because only Chromium has screen capture and WebRTC. It captures the picture and the
// sound that the main process chose and sends them to one browser. Nothing is recorded or saved.
import { CONTROL_CHANNEL, DEFAULT_QUALITY, HostMessage, IceServers, parseViewerMessage, RtcIcePayload, StreamQuality } from '@ownstream/shared';
import type { StreamWindow } from './bridge';

const app = window as unknown as StreamWindow;
const bridge = app.stream;

let media: MediaStream | null = null;
let quality: StreamQuality = DEFAULT_QUALITY;
let connection: ViewerConnection | null = null;
let shown: HostMessage | null = null;

/** The sound of the PC must arrive unchanged: these filters are made for voices. */
const SOUND = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 };

app.setQuality = (wanted) => void (quality = wanted);

app.startCapture = async () => {
  const video = videoConstraints(quality);
  const next = await navigator.mediaDevices
    .getDisplayMedia({ video, audio: SOUND })
    // An old Windows cannot capture the sound of one program. Then there is no sound, never that of the whole PC.
    .catch(() => navigator.mediaDevices.getDisplayMedia({ video, audio: false }));
  const [track] = next.getVideoTracks();
  // Prefer a steady frame rate over sharp text.
  track.contentHint = 'motion';
  track.onended = () => media === next && bridge.captureEnded();
  await swap(next);
};

app.stopCapture = () => void swap(null);

async function swap(next: MediaStream | null): Promise<void> {
  const old = media;
  media = next;
  await connection?.useTracks();
  old?.getTracks().forEach((track) => track.stop());
}

bridge.onTell((message) => {
  shown = message;
  connection?.tell();
});
bridge.onOffer(({ sdp, iceServers }) => {
  connection?.close();
  connection = new ViewerConnection(iceServers);
  void connection.answer(sdp);
});
bridge.onIce((candidate) => connection?.addCandidate(candidate));

/** The connection to one browser tab. A new offer, for example after a page refresh, replaces it. */
class ViewerConnection {
  private readonly pc: RTCPeerConnection;
  private readonly waiting: RTCIceCandidateInit[] = [];
  private control: RTCDataChannel | null = null;
  private readonly statsTimer = setInterval(() => void this.measure(), 1_000);

  constructor(iceServers: IceServers) {
    this.pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate) bridge.ice(candidate.toJSON() as RtcIcePayload['candidate']);
    };
    this.pc.ondatachannel = ({ channel }) => {
      channel.onmessage = ({ data }) => this.receive(channel, data);
      if (channel.label !== CONTROL_CHANNEL) return;
      this.control = channel;
      channel.onclose = () => connection === this && bridge.closed();
      channel.onopen = () => this.tell();
      this.tell();
    };
  }

  async answer(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: withStartBitrate(sdp, quality.bitrateKbps) });
    this.waiting.splice(0).forEach((candidate) => this.addCandidate(candidate));
    // The browser asked for one picture and one sound. What is sent there can change later without a new offer.
    const together = new MediaStream();
    for (const transceiver of this.pc.getTransceivers()) {
      transceiver.direction = 'sendonly';
      transceiver.sender.setStreams(together);
    }
    await this.useTracks();
    await this.pc.setLocalDescription();
    bridge.answer(this.pc.localDescription!.sdp);
    await this.applyQuality();
  }

  /** Sends what is captured now. */
  async useTracks(): Promise<void> {
    const tracks = media?.getTracks() ?? [];
    await Promise.all(this.pc.getTransceivers().map(({ sender, receiver }) => sender.replaceTrack(tracks.find(({ kind }) => kind === receiver.track.kind) ?? null)));
    await this.applyQuality();
  }

  tell(): void {
    if (shown && this.control?.readyState === 'open') this.control.send(JSON.stringify(shown));
  }

  addCandidate(candidate: RTCIceCandidateInit): void {
    if (!this.pc.remoteDescription) this.waiting.push(candidate);
    // A candidate of an older connection does not fit any more. That is harmless.
    else void this.pc.addIceCandidate(candidate).catch(() => undefined);
  }

  close(): void {
    clearInterval(this.statsTimer);
    this.pc.close();
  }

  private receive(channel: RTCDataChannel, data: unknown): void {
    const message = parseViewerMessage(data);
    if (!message) return;
    if (message.type === 'ping') {
      const pong: HostMessage = { type: 'pong', t: message.t };
      channel.send(JSON.stringify(pong));
      bridge.heard();
    } else if (message.type === 'quality') {
      const { width, height, frameRate, bitrateKbps } = message;
      quality = { width, height, frameRate, bitrateKbps };
      void this.applyQuality();
    } else {
      bridge.input(data as string);
    }
  }

  private async applyQuality(): Promise<void> {
    await media?.getVideoTracks()[0].applyConstraints(videoConstraints(quality));
    const sender = this.pc.getTransceivers().find(({ receiver }) => receiver.track.kind === 'video')?.sender;
    const parameters = sender?.getParameters();
    // There are no encodings until the answer is made.
    if (!sender || !parameters?.encodings.length) return;
    for (const encoding of parameters.encodings) {
      encoding.maxBitrate = quality.bitrateKbps * 1_000;
      encoding.maxFramerate = quality.frameRate;
      encoding.networkPriority = 'high';
    }
    parameters.degradationPreference = 'maintain-framerate';
    await sender.setParameters(parameters);
  }

  private async measure(): Promise<void> {
    if (this.pc.connectionState !== 'connected') return;
    let fps: number | null = null;
    let delayMs: number | null = null;
    (await this.pc.getStats()).forEach((stat: { type: string; kind?: string; framesPerSecond?: number; nominated?: boolean; currentRoundTripTime?: number }) => {
      if (stat.type === 'outbound-rtp' && stat.kind === 'video') fps = stat.framesPerSecond ?? null;
      if (stat.type === 'candidate-pair' && stat.nominated && stat.currentRoundTripTime !== undefined) delayMs = stat.currentRoundTripTime * 1_000;
    });
    bridge.stats({ fps, delayMs });
  }
}

/**
 * Chromium looks for a new picture at fixed moments and misses some. Looking twice as often gives the full frame
 * rate (60 instead of 55 in the test); the encoder still sends only as many as the quality asks for.
 */
function videoConstraints({ width, height, frameRate }: StreamQuality): MediaTrackConstraints {
  const looks = Math.min(120, frameRate * 2);
  return { width: { max: width }, height: { max: height }, frameRate: { ideal: looks, max: looks } };
}

/** WebRTC starts with a very low bitrate and raises it slowly. A game should look right from the first second. */
function withStartBitrate(sdp: string, bitrateKbps: number): string {
  const h264 = [...sdp.matchAll(/a=rtpmap:(\d+) H264\/90000/gi)].map(([, type]) => type);
  if (!h264.length) return sdp;
  const start = Math.round(bitrateKbps / 2);
  return sdp.replace(new RegExp(`(a=fmtp:(?:${h264.join('|')}) [^\\r\\n]*)`, 'g'), `$1;x-google-start-bitrate=${start}`);
}
