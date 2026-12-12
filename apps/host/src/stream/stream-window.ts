// Runs in a hidden window, because only Chromium has screen capture and WebRTC. It captures the screen and
// the sound of this PC and sends them to one browser. Nothing is recorded or saved.
import { CONTROL_CHANNEL, HostMessage, IceServers, parseViewerMessage, RtcIcePayload, StreamQuality } from '@ownstream/shared';
import type { StreamWindow } from './bridge';

const app = window as unknown as StreamWindow;
const bridge = app.stream;

let media: MediaStream | null = null;
let quality: StreamQuality;
let connection: ViewerConnection | null = null;

app.startCapture = async (wanted) => {
  quality = wanted;
  media = await navigator.mediaDevices.getDisplayMedia({
    video: videoConstraints(wanted),
    // The sound of the PC must arrive unchanged: these filters are made for voices.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
  });
  const [video] = media.getVideoTracks();
  // Prefer a steady frame rate over sharp text.
  video.contentHint = 'motion';
  video.onended = () => bridge.captureEnded();
};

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
  private videoSender: RTCRtpSender | null = null;
  private readonly statsTimer = setInterval(() => void this.measure(), 1_000);

  constructor(iceServers: IceServers) {
    this.pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate) bridge.ice(candidate.toJSON() as RtcIcePayload['candidate']);
    };
    this.pc.ondatachannel = ({ channel }) => {
      channel.onmessage = ({ data }) => this.receive(channel, data);
      if (channel.label === CONTROL_CHANNEL) channel.onclose = () => connection === this && bridge.closed();
    };
  }

  async answer(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: withStartBitrate(sdp, quality.bitrateKbps) });
    this.waiting.splice(0).forEach((candidate) => this.addCandidate(candidate));
    for (const track of media?.getTracks() ?? []) {
      const sender = this.pc.addTrack(track, media!);
      if (track.kind === 'video') this.videoSender = sender;
    }
    await this.pc.setLocalDescription();
    bridge.answer(this.pc.localDescription!.sdp);
    await this.applyQuality();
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
    if (!this.videoSender) return;
    const parameters = this.videoSender.getParameters();
    for (const encoding of parameters.encodings) {
      encoding.maxBitrate = quality.bitrateKbps * 1_000;
      encoding.maxFramerate = quality.frameRate;
      encoding.networkPriority = 'high';
    }
    parameters.degradationPreference = 'maintain-framerate';
    await this.videoSender.setParameters(parameters);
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

function videoConstraints({ width, height, frameRate }: StreamQuality): MediaTrackConstraints {
  return { width: { max: width }, height: { max: height }, frameRate: { ideal: frameRate, max: frameRate } };
}

/** WebRTC starts with a very low bitrate and raises it slowly. A game should look right from the first second. */
function withStartBitrate(sdp: string, bitrateKbps: number): string {
  const h264 = [...sdp.matchAll(/a=rtpmap:(\d+) H264\/90000/gi)].map(([, type]) => type);
  if (!h264.length) return sdp;
  const start = Math.round(bitrateKbps / 2);
  return sdp.replace(new RegExp(`(a=fmtp:(?:${h264.join('|')}) [^\\r\\n]*)`, 'g'), `$1;x-google-start-bitrate=${start}`);
}
