import { BrowserWindow, desktopCapturer, powerSaveBlocker, session as electronSession } from 'electron';
import { join } from 'node:path';
import { DEFAULT_QUALITY, parseViewerMessage, RealtimeEvent, RtcIcePayload, RtcOfferToHostPayload, SessionRequestPayload } from '@ownstream/shared';
import { LaunchError } from '../core/launcher';
import type { RtcSignal, StreamEngine, StreamEngineContext, StreamEngineFactory } from '../core/stream-engine';
import { StreamIpc, StreamSample } from './bridge';
import { RemoteInput, SendInput } from './remote-input';
import { isSunshineRunning } from './sunshine';
import { ViewerWatch } from './viewer-watch';
import { windowsSendInput } from './windows-input';

const PARTITION = 'ownstream-stream';

export interface StreamEngineOptions {
  /** Folder with stream.html and the two scripts. */
  files: string;
  log: (text: string) => void;
  /** Replaced in tests, so they do not move the mouse of the person who runs them. */
  sendInput?: SendInput;
}

/** Built in mode: a hidden window sends the screen. Pro mode: Sunshine does it, and this app only starts the game. */
export const createStreamEngine =
  (options: StreamEngineOptions): StreamEngineFactory =>
  (context) =>
    new HostStreamEngine(context, options);

class HostStreamEngine implements StreamEngine {
  private stream: BuiltInStream | null = null;

  constructor(
    private readonly context: StreamEngineContext,
    private readonly options: StreamEngineOptions,
  ) {}

  async start(request: SessionRequestPayload): Promise<void> {
    if (request.engine === 'pro') {
      if (!(await isSunshineRunning())) throw new LaunchError('Sunshine is not running on the PC. Start it there, or choose a profile with the built in engine.');
      return;
    }
    this.stream = new BuiltInStream(request.sessionId, this.context, this.options);
    await this.stream.start(request.profile ?? DEFAULT_QUALITY);
  }

  async stop(): Promise<{ avgFps?: number; avgLatencyMs?: number }> {
    const { stream } = this;
    this.stream = null;
    return stream?.stop() ?? {};
  }

  onSignal(event: RtcSignal, payload: unknown): void {
    this.stream?.onSignal(event, payload);
  }
}

class BuiltInStream {
  private window: BrowserWindow | null = null;
  private input: RemoteInput | null = null;
  private watch: ViewerWatch | null = null;
  private awake: number | null = null;
  private readonly samples: StreamSample[] = [];

  constructor(
    private readonly sessionId: string,
    private readonly context: StreamEngineContext,
    private readonly options: StreamEngineOptions,
  ) {}

  async start(quality: typeof DEFAULT_QUALITY): Promise<void> {
    this.input = new RemoteInput(this.options.sendInput ?? windowsSendInput());
    const window = (this.window = this.createWindow());
    this.listen(window);
    try {
      await window.loadFile(join(this.options.files, 'stream.html'));
      // true: counts as a user gesture, which a screen capture needs.
      await window.webContents.executeJavaScript(`startCapture(${JSON.stringify(quality)})`, true);
    } catch (err) {
      this.options.log(`The screen could not be captured: ${err instanceof Error ? err.message : String(err)}`);
      throw new LaunchError('The screen of the PC could not be captured');
    }
    this.awake = powerSaveBlocker.start('prevent-display-sleep');
    this.watch = new ViewerWatch((reason) => this.context.endSession(reason));
  }

  stop(): { avgFps?: number; avgLatencyMs?: number } {
    this.watch?.stop();
    this.input?.releaseAll();
    if (this.awake !== null) powerSaveBlocker.stop(this.awake);
    this.window?.destroy();
    this.window = null;
    const avgFps = average(this.samples.map((sample) => sample.fps));
    const avgLatencyMs = average(this.samples.map((sample) => sample.delayMs));
    return { ...(avgFps === null ? {} : { avgFps: Math.round(avgFps * 10) / 10 }), ...(avgLatencyMs === null ? {} : { avgLatencyMs: Math.round(avgLatencyMs) }) };
  }

  onSignal(event: RtcSignal, payload: unknown): void {
    if (event === RealtimeEvent.RtcOffer) {
      const { sdp, iceServers } = payload as RtcOfferToHostPayload;
      this.input?.releaseAll();
      this.window?.webContents.send(StreamIpc.Offer, { sdp, iceServers: iceServers ?? [] });
    } else {
      this.window?.webContents.send(StreamIpc.Ice, (payload as RtcIcePayload).candidate);
    }
  }

  private createWindow(): BrowserWindow {
    const session = electronSession.fromPartition(PARTITION);
    session.setDisplayMediaRequestHandler((_request, answer) => {
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then(
        // loopback is the sound that this PC plays, not its microphone.
        ([screen]) => answer(screen ? { video: screen, audio: 'loopback' } : {}),
        () => answer({}),
      );
    });
    session.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === 'display-capture' || permission === 'media'));
    return new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: { preload: join(this.options.files, 'stream-preload.js'), partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
  }

  private listen(window: BrowserWindow): void {
    const { ipc } = window.webContents;
    const { sessionId } = this;
    ipc.on(StreamIpc.Answer, (_event, sdp: string) => this.context.emit(RealtimeEvent.RtcAnswer, { sessionId, sdp }));
    ipc.on(StreamIpc.OwnIce, (_event, candidate: RtcIcePayload['candidate']) => this.context.emit(RealtimeEvent.RtcIce, { sessionId, candidate }));
    ipc.on(StreamIpc.Heard, () => this.watch?.heard());
    ipc.on(StreamIpc.Closed, () => this.input?.releaseAll());
    ipc.on(StreamIpc.Stats, (_event, sample: StreamSample) => this.samples.push(sample));
    ipc.on(StreamIpc.CaptureEnded, () => this.context.endSession('the screen capture stopped'));
    ipc.on(StreamIpc.Input, (_event, text: unknown) => {
      const message = parseViewerMessage(text);
      if (message && message.type !== 'ping' && message.type !== 'quality') this.input?.handle(message);
    });
    window.webContents.on('render-process-gone', () => this.window && this.context.endSession('the stream stopped unexpectedly'));
  }
}

function average(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}
