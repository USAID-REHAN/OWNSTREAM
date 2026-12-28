import { DEFAULT_QUALITY, RealtimeAck, RealtimeEvent, SESSION_GRACE_MS, SessionEndPayload, SessionRejectPayload, SessionRequestPayload } from '@ownstream/shared';
import type { ApprovalDesk } from './approvals';
import { NO_ANSWER, NOT_CONNECTED } from './connection';
import type { Desktop } from './desktop';
import { GameWatch } from './game-watch';
import { Game, LaunchError, Launcher } from './launcher';
import type { Outbox } from './outbox';
import { parseSessionId, parseSessionRequest } from './payloads';
import type { HostStore } from './store';
import type { RtcSignal, StreamEngine } from './stream-engine';

/** The server gives up on a request after two minutes, so both questions together have to fit into that time. */
export const REQUEST_TIMEOUT_MS = 115_000;
const IDLE_CHECK_MS = 10_000;
/** The server refuses a longer reason. */
const MAX_REASON = 200;
/** A big game needs about this much. */
const LITTLE_MEMORY_GB = 6;

export interface SessionView {
  sessionId: string;
  status: 'asking' | 'starting' | 'active';
  /** Null when the desktop is shared. */
  gameTitle: string | null;
  startedAt: string | null;
}

interface OpenSession {
  request: SessionRequestPayload;
  status: SessionView['status'];
  startedAt: number | null;
  /** Aborted when the session is closed, also while the person at the PC is still being asked. */
  closed: AbortController;
  idleTimer: NodeJS.Timeout | null;
  watch: GameWatch | null;
  /** The game was started, or is being started now. */
  launched: boolean;
}

export interface SessionManagerDeps {
  store: HostStore;
  approvals: ApprovalDesk;
  launcher: Launcher;
  engine: StreamEngine;
  outbox: Outbox;
  send: (event: string, payload: unknown) => Promise<RealtimeAck>;
  /** Null when a session may start now, otherwise the reason it may not. */
  refusal: () => string | null;
  /** Seconds since the last key press or mouse move on this PC. */
  idleSeconds: () => number;
  /** Nobody can answer a question at a locked PC. */
  isLocked: () => boolean;
  /** The person at the PC wants to be asked about every session. */
  askAlways: () => boolean;
  /** The windows of this PC. Missing in tests, and then a session never shows or ends with a game. */
  desktop?: Desktop;
  /** The folder a game is installed in, or null. */
  gameFolder: (game: Game) => Promise<string | null>;
  /** The screen takes the size of the stream while somebody plays, and the game fills it. */
  fitScreen: () => boolean;
  /** The website may open the whole desktop. */
  /** Minutes without a key press after which this PC ends a session by itself, or null. */
  idleLimit: () => number | null;
  onStatus: (sessionId: string, status: 'asking' | 'starting' | 'active' | 'ended' | 'rejected', reason?: string) => void;
  onChange: () => void;
  log: (text: string) => void;
  requestTimeoutMs?: number;
  graceMs?: number;
  watchTickMs?: number;
  idleCheckMs?: number;
}

/**
 * Game sessions (Implementation Plan sections 9.2 and 10.7): asks the person at the PC when needed,
 * starts the game, and ends the session on either side's request, when nobody uses it, or with the game.
 */
export class SessionManager {
  private current: OpenSession | null = null;
  private graceTimer: NodeJS.Timeout | null = null;
  /** Resolves when the game of the last session is gone. */
  private closing: Promise<void> = Promise.resolve();
  /** Aborted when the next session begins, which must not wait for a game that never came. */
  private late = new AbortController();

  constructor(private readonly deps: SessionManagerDeps) {}

  get view(): SessionView | null {
    if (!this.current) return null;
    const { request, status, startedAt } = this.current;
    return {
      sessionId: request.sessionId,
      status,
      gameTitle: request.game?.title ?? null,
      startedAt: startedAt ? new Date(startedAt).toISOString() : null,
    };
  }

  /** session:request */
  async handleRequest(body: unknown): Promise<void> {
    const request = parseSessionRequest(body);
    if (!request) {
      const sessionId = parseSessionId(body);
      if (sessionId) await this.reject(sessionId, 'The PC could not read this request');
      return;
    }
    if (this.current?.request.sessionId === request.sessionId) return;
    const refusal = this.deps.refusal() ?? (this.current ? 'Another session is already open on the PC' : null);
    if (refusal) return this.reject(request.sessionId, refusal);

    const session: OpenSession = { request, status: 'asking', startedAt: null, closed: new AbortController(), idleTimer: null, watch: null, launched: false };
    this.current = session;
    this.deps.log(`Session requested: ${titleOf(request)}`);
    this.deps.onChange();
    try {
      await this.open(session);
    } catch (err) {
      // Closed in the meantime: whoever closed it has already cleaned up.
      if (session.closed.signal.aborted) return;
      const reason = err instanceof Refused || err instanceof LaunchError ? err.message : 'The PC could not start this session';
      this.forget(session);
      await this.reject(request.sessionId, reason);
    }
  }

  /** session:end: ended or cancelled on the website, or given up by the server. */
  async handleEnd(body: unknown): Promise<void> {
    const sessionId = parseSessionId(body);
    if (sessionId && this.current?.request.sessionId === sessionId) await this.close('ended from the website', false);
  }

  /** rtc:offer and rtc:ice, only for the open session. */
  handleSignal(event: RtcSignal, payload: unknown): void {
    const sessionId = parseSessionId(payload);
    if (sessionId && this.current?.request.sessionId === sessionId && this.current.status !== 'asking') this.deps.engine.onSignal(event, payload);
  }

  /**
   * Ends the open session from this side. Resolves once the server knows, if it can be reached. The game is closed
   * too, unless keepGame says that somebody at the PC may go on with it.
   */
  end(reason: string, { keepGame = false } = {}): Promise<void> {
    return this.close(reason, true, keepGame);
  }

  /** Resolves when the game of the last session is closed, or could not be closed. */
  gameClosed(): Promise<void> {
    return this.closing;
  }

  /** The session a game still runs in, for the server to recognise it after a break. */
  get runningId(): string | null {
    return this.current?.status === 'active' ? this.current.request.sessionId : null;
  }

  /** The picture goes straight to the browser, so a running game can do without the server for a while. */
  serverLost(): void {
    const reason = 'the connection to the server was lost';
    if (!this.runningId) return void this.end(reason);
    this.graceTimer ??= setTimeout(() => void this.end(reason), this.deps.graceMs ?? SESSION_GRACE_MS);
  }

  serverBack(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
  }

  /** Asks, checks and starts. Throws when the session cannot be opened. */
  private async open(session: OpenSession): Promise<void> {
    const { request, closed } = session;
    const { game, sessionId } = request;
    // Ownstream shares games, never the desktop of the PC: a session without a game is refused.
    if (!game) throw new Refused('Only games can be played. Choose a game on the website');
    if (request.engine !== 'builtin') throw new Refused('Pro mode was removed, because it showed the whole desktop. Use a stream profile that plays in the browser');
    const problem = await this.deps.launcher.check(game);
    closed.signal.throwIfAborted();
    if (problem) throw new Refused(problem);
    const folder = await this.deps.gameFolder(game).catch(() => null);
    closed.signal.throwIfAborted();
    const deadline = Date.now() + (this.deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS);
    // The game of the session before must be gone, or it would be taken for a program that has to stay open.
    this.late.abort();
    await this.closing;
    closed.signal.throwIfAborted();
    await this.askPermission(session, deadline);

    session.status = 'starting';
    this.deps.onStatus(sessionId, 'starting');
    this.deps.onChange();
    try {
      await this.deps.engine.start(request);
      closed.signal.throwIfAborted();
      await this.play(session, game, folder);
      closed.signal.throwIfAborted();

      const ack = await this.deps.send(RealtimeEvent.SessionApprove, { sessionId });
      closed.signal.throwIfAborted();
      if (!ack.ok) this.abandon(session, ack.error);
      closed.signal.throwIfAborted();
    } catch (err) {
      await this.stopEngine();
      throw err;
    }
    session.status = 'active';
    session.startedAt = Date.now();
    this.watchIdle(session);
    this.deps.log(`Session started: ${titleOf(request)}`);
    this.deps.onStatus(sessionId, 'active');
    this.deps.onChange();
  }

  /** Starts the game and follows its window. Only this window is ever captured. */
  private async play(session: OpenSession, game: Game, folder: string | null): Promise<void> {
    const { desktop, engine } = this.deps;
    const { request, closed } = session;
    if (desktop) {
      if (folder === null && game.launch !== 'command') {
        throw new LaunchError(`The folder of this game was not found, so the PC cannot show only the game. Check that ${game.launch === 'steam' ? 'Steam' : 'Epic Games'} has installed it`);
      }
      const free = desktop.freeMemoryGb();
      if (free < LITTLE_MEMORY_GB) this.deps.log(`Only ${free.toFixed(1)} GB of memory is free. Windows may close the game. Close other programs before playing`);
      const fit = this.deps.fitScreen();
      if (fit) desktop.useSize(sizeFor(request.profile ?? DEFAULT_QUALITY));
      const isGame = await this.deps.launcher.gameCheck();
      closed.signal.throwIfAborted();
      session.watch = new GameWatch(desktop, {
        fill: fit,
        isGame,
        tickMs: this.deps.watchTickMs,
        onPicture: (picture) => engine.show(picture),
        onClosed: (reason) => void this.end(reason),
      });
    }
    // The session can end while the game is being started, and then the game has to be closed as well.
    const shell = game.launch === 'command';
    session.watch?.knows({ root: null, folder, shell });
    session.launched = true;
    const program = await this.deps.launcher.launch(game).catch((err: unknown) => {
      session.launched = false;
      throw err;
    });
    const place = { root: program?.pid ?? null, folder, shell };
    session.watch?.knows(place);
    closed.signal.throwIfAborted();
    session.watch?.follow(place);
    void program?.exited.then((code) => {
      if (code && this.current === session) this.deps.log(`The program of ${game.title} ended with error 0x${(code >>> 0).toString(16).toUpperCase()}`);
    });
  }

  /** The server did not accept the approval: the request was withdrawn, or the connection broke just now. */
  private abandon(session: OpenSession, error: string): void {
    const { sessionId } = session.request;
    this.forget(session);
    this.deps.log('The session was closed before it started');
    this.deps.onStatus(sessionId, 'ended', 'The session was closed before it started');
    // Without an answer the server may think the session is running.
    if (error === NO_ANSWER || error === NOT_CONNECTED) void this.deps.outbox.post(RealtimeEvent.SessionEnd, { sessionId });
  }

  /** The questions for the person at the PC: may this session start, and may the website start this program? */
  private async askPermission(session: OpenSession, deadline: number): Promise<void> {
    const { request, closed } = session;
    const { game } = request;
    const ask = async (kind: 'session' | 'program', title: string, message: string, detail?: string) => {
      if (this.deps.isLocked()) {
        throw new Refused(kind === 'session' ? 'The PC is locked, so nobody can accept this session there' : 'The PC is locked. Start this game once while it is unlocked, and allow it there');
      }
      this.deps.onStatus(request.sessionId, 'asking');
      const { result } = this.deps.approvals.ask({ kind, title, message, detail, timeoutMs: deadline - Date.now(), signal: closed.signal });
      const answer = await result;
      closed.signal.throwIfAborted();
      if (answer === 'timeout') throw new Refused('Nobody answered at the PC in time');
      if (answer !== 'approve') throw new Refused(kind === 'session' ? 'Refused on the PC' : 'Starting this program was not allowed on the PC');
    };

    if (request.needsApproval || this.deps.askAlways()) {
      await ask('session', 'Allow this session?', `Your website account wants to start: ${titleOf(request)}`);
    }
    if (game && this.deps.launcher.needsPermission(game) && !this.deps.store.isProgramAllowed(game.launch, game.launchTarget)) {
      await ask(
        'program',
        'Allow the website to start this program?',
        `It is saved in your library as "${game.title}". You are asked only the first time.`,
        game.launchTarget,
      );
      this.deps.store.allowProgram(game.launch, game.launchTarget);
      this.deps.log(`Allowed the website to start the program of "${game.title}"`);
    }
  }

  private async close(reason: string, report: boolean, keepGame = false): Promise<void> {
    const session = this.current;
    if (!session || session.closed.signal.aborted) return;
    const { sessionId } = session.request;
    const { status, startedAt } = session;
    this.forget(session, keepGame);
    this.deps.log(startedAt ? `Session ended after ${duration(Date.now() - startedAt)}: ${reason}` : `Session request closed: ${reason}`);
    this.deps.onStatus(sessionId, 'ended', reason);
    // While it is still starting, open() stops the engine itself.
    const averages = status === 'active' ? await this.stopEngine() : {};
    if (!report) return;
    const payload: SessionEndPayload = { sessionId, ...averages, reason: sentence(reason) };
    await this.deps.outbox.post(RealtimeEvent.SessionEnd, payload);
  }

  private forget(session: OpenSession, keepGame = false): void {
    if (session.idleTimer) clearInterval(session.idleTimer);
    if (this.current === session) this.current = null;
    this.serverBack();
    if (session.watch) {
      session.watch.stop();
      this.deps.desktop?.restoreSize();
      if (session.launched && !keepGame) this.closing = this.closeGame(session.watch, titleOf(session.request));
    }
    session.closed.abort();
    this.deps.onChange();
  }

  /** The server already knows that the session is over, so nobody waits for this except the next user of the PC. */
  private async closeGame(watch: GameWatch, title: string): Promise<void> {
    this.late = new AbortController();
    const end = await watch.closeGame(this.late.signal);
    if (end === 'closed') this.deps.log(`Closed ${title}`);
    if (end === 'forced') this.deps.log(`${title} did not close by itself, so it was closed by force`);
    if (end === 'kept') this.deps.log(`${title} was already open before the session, so it stays open`);
    if (end === 'unknown') this.deps.log(`${title} was not found on the PC, so there was nothing to close`);
    if (end === 'failed') this.deps.log(`${title} could not be closed. Close it on the PC. It may run as administrator`);
  }

  private async stopEngine(): Promise<{ avgFps?: number; avgLatencyMs?: number }> {
    const { avgFps, avgLatencyMs } = await this.deps.engine.stop().catch(() => ({ avgFps: undefined, avgLatencyMs: undefined }));
    // The server refuses the whole message when a number is outside its range.
    return {
      ...(inRange(avgFps, 999) ? { avgFps } : {}),
      ...(inRange(avgLatencyMs, 60_000) ? { avgLatencyMs } : {}),
    };
  }

  private async reject(sessionId: string, reason: string): Promise<void> {
    const payload: SessionRejectPayload = { sessionId, reason: reason.slice(0, MAX_REASON) };
    this.deps.log(`Session refused: ${reason}`);
    this.deps.onStatus(sessionId, 'rejected', reason);
    await this.deps.send(RealtimeEvent.SessionReject, payload);
  }

  /** Ends a session nobody uses, when an access rule or a setting of this PC asks for it. The shorter time counts. */
  private watchIdle(session: OpenSession): void {
    const limits = [session.request.idleTimeoutMinutes, this.deps.idleLimit()].filter((limit) => typeof limit === 'number' && limit > 0);
    const minutes = Math.min(...(limits as number[]));
    if (!Number.isFinite(minutes)) return;
    session.idleTimer = setInterval(() => {
      // Time before the session started does not count as idle.
      const idleMs = Math.min(this.deps.idleSeconds() * 1000, Date.now() - (session.startedAt ?? Date.now()));
      if (idleMs >= minutes * 60_000) void this.close(`nobody used it for ${minutes} minutes`, true);
    }, this.deps.idleCheckMs ?? IDLE_CHECK_MS);
  }
}

/** The session was refused here. The message is shown on the website. */
class Refused extends Error {}

const inRange = (value: number | undefined, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
/** A small stream looks best when the PC draws Full HD and the picture is made smaller afterwards. */
const sizeFor = ({ width, height }: { width: number; height: number }) => ({ width: Math.max(width, DEFAULT_QUALITY.width), height: Math.max(height, DEFAULT_QUALITY.height) });
const sentence = (text: string) => (text[0].toUpperCase() + text.slice(1)).slice(0, MAX_REASON);
const titleOf = (request: SessionRequestPayload) => request.game?.title ?? 'the desktop of this PC';

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
