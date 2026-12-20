import type { App } from 'electron';
import { BrowserWindow, desktopCapturer, powerSaveBlocker, session as electronSession } from 'electron';
import { join } from 'node:path';
import { DEFAULT_QUALITY, HostMessage, parseViewerMessage, RealtimeEvent, RtcIcePayload, RtcOfferToHostPayload, SessionRequestPayload } from '@ownstream/shared';
import type { Desktop } from '../core/desktop';
import type { GameWindow, Picture } from '../core/game-watch';
import { LaunchError } from '../core/launcher';
import type { RtcSignal, StreamEngine, StreamEngineContext, StreamEngineFactory } from '../core/stream-engine';
import { StreamIpc, StreamSample } from './bridge';
import { GameInput } from './game-input';
import { RemoteInput, SendInput } from './remote-input';
import { isSunshineRunning } from './sunshine';
import { ViewerWatch } from './viewer-watch';
import { windowsSendInput } from './windows-input';

const PARTITION = 'ownstream-stream';
/** A capture can break when a game changes its screen mode. When it keeps breaking, something else is wrong. */
const MAX_FAILURES = 8;
const RETRY_MS = 1_000;

/**
 * Keeps the pictures on the graphics card from the capture to the encoder. On the test laptop a Full HD game then
 * reaches 60 pictures a second instead of about 37. Has to be called before Electron is ready. It needs Windows 11
 * 24H2; an older Windows ignores it. OWNSTREAM_PLAIN_CAPTURE=1 turns it off.
 */
export function useFastCapture(app: App): void {
  if (process.env.OWNSTREAM_PLAIN_CAPTURE !== '1') app.commandLine.appendSwitch('enable-features', 'WebRtcAllowWgcUsingTexture,MediaFoundationD3DVideoProcessing');
}

export interface StreamEngineOptions {
  /** Folder with stream.html and the two scripts. */
  files: string;
  log: (text: string) => void;
  desktop: Desktop;
  /** Replaced in tests, so they do not move the mouse of the person who runs them. */
  sendInput?: SendInput;
}

/** Built in mode: a hidden window sends the picture of the game. Pro mode: Sunshine does it, and this app only starts the game. */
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
    await this.stream.start(request.profile ?? DEFAULT_QUALITY, request.game === null);
  }

  show(picture: Picture): void {
    this.stream?.show(picture);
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
  private input: RemoteInput | GameInput | null = null;
  private wholeDesktop = false;
  /** The window that is captured in a session with a game. */
  private game: GameWindow | null = null;
  /** One capture at a time, in the order the windows came. */
  private capturing: Promise<void> = Promise.resolve();
  private failures = 0;
  private watch: ViewerWatch | null = null;
  private awake: number | null = null;
  private readonly samples: StreamSample[] = [];

  constructor(
    private readonly sessionId: string,
    private readonly context: StreamEngineContext,
    private readonly options: StreamEngineOptions,
  ) {}

  async start(quality: typeof DEFAULT_QUALITY, wholeDesktop: boolean): Promise<void> {
    const remote = new RemoteInput(this.options.sendInput ?? windowsSendInput());
    this.input = wholeDesktop ? remote : new GameInput(remote, this.options.desktop);
    this.wholeDesktop = wholeDesktop;
    const window = (this.window = this.createWindow());
    this.listen(window);
    try {
      await window.loadFile(join(this.options.files, 'stream.html'));
      await this.call(`setQuality(${JSON.stringify(quality)})`);
      if (wholeDesktop) await this.call('startCapture()');
    } catch (err) {
      this.options.log(`The screen could not be captured: ${textOf(err)}`);
      throw new LaunchError('The screen of the PC could not be captured');
    }
    this.tell({ type: 'shown', what: wholeDesktop ? 'desktop' : 'starting' });
    this.awake = powerSaveBlocker.start('prevent-display-sleep');
    this.watch = new ViewerWatch((reason) => this.context.endSession(reason));
  }

  /** The window of the game appeared, changed or went away. */
  show({ shown, window, freeGb }: Picture): void {
    const changed = window?.handle !== this.game?.handle;
    this.game = window;
    if (this.input instanceof GameInput) this.input.use(window);
    this.tell({ type: 'shown', what: shown, ...(freeGb === undefined ? {} : { freeGb }) });
    if (!changed) return;
    this.failures = 0;
    this.capture();
  }

  private capture(): void {
    const { game } = this;
    this.capturing = this.capturing
      .then(async () => {
        // Another window may have come while this one was waiting.
        if (this.window && this.game?.handle === game?.handle) await this.call(game ? 'startCapture()' : 'stopCapture()');
      })
      .catch((err) => this.captureFailed(textOf(err)));
  }

  private captureFailed(text: string): void {
    if (!this.window) return;
    this.options.log(`The capture stopped: ${text}`);
    if (this.wholeDesktop) return this.context.endSession('the screen capture stopped');
    this.failures += 1;
    if (this.failures > MAX_FAILURES) return this.context.endSession('the picture of the game could not be captured');
    setTimeout(() => this.game && this.capture(), RETRY_MS);
  }

  /** true: counts as a user gesture, which a capture needs. */
  private call(code: string): Promise<void> {
    return this.window!.webContents.executeJavaScript(code, true) as Promise<void>;
  }

  private tell(message: HostMessage): void {
    this.window?.webContents.send(StreamIpc.Tell, message);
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
    session.setDisplayMediaRequestHandler(({ audioRequested }, answer) => {
      const { game } = this;
      if (!this.wholeDesktop) {
        if (!game) return answer({});
        // Chromium reads these names: one window, and the sound of one program with everything it started.
        const audio = `applicationLoopback:${game.pid}` as 'loopback';
        return answer({ video: { id: `window:${game.handle}:0`, name: 'game' }, ...(audioRequested ? { audio } : {}) });
      }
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
    ipc.on(StreamIpc.CaptureEnded, () => this.captureFailed('the window was closed or changed'));
    ipc.on(StreamIpc.Input, (_event, text: unknown) => {
      const message = parseViewerMessage(text);
      if (message && message.type !== 'ping' && message.type !== 'quality') this.input?.handle(message);
    });
    window.webContents.on('render-process-gone', () => this.window && this.context.endSession('the stream stopped unexpectedly'));
  }
}

/**
 * A big game can use the whole processor. The little that the stream needs has to come first then, or the picture
 * stutters although the game runs well. This covers every process of the app, because Chromium captures in one,
 * encodes in another and sends from a third.
 */
const textOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function average(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}
