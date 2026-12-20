import type { HostMessage, IceServers, RtcIcePayload, StreamQuality } from '@ownstream/shared';

/** What the hidden stream window may ask of the main process, and the other way round (see stream-preload.ts). */
export interface StreamBridge {
  onOffer(listener: (offer: { sdp: string; iceServers: IceServers }) => void): void;
  onIce(listener: (candidate: RtcIcePayload['candidate']) => void): void;
  /** What the browser has to know about the picture. */
  onTell(listener: (message: HostMessage) => void): void;
  answer(sdp: string): void;
  ice(candidate: RtcIcePayload['candidate']): void;
  /** One input message of the browser, unread. The main process checks it again. */
  input(text: string): void;
  /** The browser is still there. */
  heard(): void;
  /** The browser closed the connection. */
  closed(): void;
  stats(sample: StreamSample): void;
  captureEnded(): void;
}

export interface StreamSample {
  fps: number | null;
  delayMs: number | null;
}

/** Channel names between the stream window and the main process. */
export const StreamIpc = {
  Offer: 'stream:offer',
  Ice: 'stream:ice',
  Tell: 'stream:tell',
  Answer: 'stream:answer',
  OwnIce: 'stream:own-ice',
  Input: 'stream:input',
  Heard: 'stream:heard',
  Closed: 'stream:closed',
  Stats: 'stream:stats',
  CaptureEnded: 'stream:capture-ended',
} as const;

export interface StreamWindow {
  stream: StreamBridge;
  setQuality(quality: StreamQuality): void;
  /** Captures what the main process chose. Called from there, because only a user gesture may start a capture. */
  startCapture(): Promise<void>;
  stopCapture(): void;
}
