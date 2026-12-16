import { RealtimeAck, RealtimeEvent, SessionEndPayload, SessionRejectPayload, SessionRequestPayload } from '@ownstream/shared';
import type { ApprovalDesk } from './approvals';
import { NO_ANSWER, NOT_CONNECTED } from './connection';
import { LaunchError, Launcher, StartedProgram } from './launcher';
import type { Outbox } from './outbox';
import { parseSessionId, parseSessionRequest } from './payloads';
import type { HostStore } from './store';
import type { RtcSignal, StreamEngine } from './stream-engine';

/** The server gives up on a request after two minutes, so both questions together have to fit into that time. */
export const REQUEST_TIMEOUT_MS = 115_000;
/** A program that ends sooner than this was probably only a launcher that started the real game. */
const MIN_RUN_MS = 60_000;
const IDLE_CHECK_MS = 10_000;
/** The server refuses a longer reason. */
const MAX_REASON = 200;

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
  /** The person at the PC wants to be asked about every session. */
  askAlways: () => boolean;
  /** Minutes without a key press after which this PC ends a session by itself, or null. */
  idleLimit: () => number | null;
  onStatus: (sessionId: string, status: 'asking' | 'starting' | 'active' | 'ended' | 'rejected', reason?: string) => void;
  onChange: () => void;
  log: (text: string) => void;
  requestTimeoutMs?: number;
  minRunMs?: number;
  idleCheckMs?: number;
}

/**
 * Game sessions (Implementation Plan sections 9.2 and 10.7): asks the person at the PC when needed,
 * starts the game, and ends the session on either side's request, when nobody uses it, or with the game.
 */
export class SessionManager {
  private current: OpenSession | null = null;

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

    const session: OpenSession = { request, status: 'asking', startedAt: null, closed: new AbortController(), idleTimer: null };
    this.current = session;
    this.deps.log(`Session requested: ${titleOf(request)}`);
    this.deps.onChange();
    try {
      const program = await this.open(session);
      if (program) void this.endWithProgram(session, program);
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

  /** Ends the open session from this side. Resolves once the server knows, if it can be reached. */
  end(reason: string): Promise<void> {
    return this.close(reason, true);
  }

  /** Asks, checks and starts. Throws when the session cannot be opened. */
  private async open(session: OpenSession): Promise<StartedProgram | null> {
    const { request, closed } = session;
    const { game, sessionId } = request;
    const problem = game && this.deps.launcher.check(game);
    if (problem) throw new Refused(problem);
    await this.askPermission(session);

    session.status = 'starting';
    this.deps.onStatus(sessionId, 'starting');
    this.deps.onChange();
    let program: StartedProgram | null = null;
    try {
      await this.deps.engine.start(request);
      closed.signal.throwIfAborted();
      program = game ? await this.deps.launcher.launch(game) : null;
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
    return program;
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
  private async askPermission(session: OpenSession): Promise<void> {
    const { request, closed } = session;
    const { game } = request;
    const deadline = Date.now() + (this.deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS);
    const ask = async (kind: 'session' | 'program', title: string, message: string, detail?: string) => {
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

  private async close(reason: string, report: boolean): Promise<void> {
    const session = this.current;
    if (!session || session.closed.signal.aborted) return;
    const { sessionId } = session.request;
    const { status, startedAt } = session;
    this.forget(session);
    this.deps.log(startedAt ? `Session ended after ${duration(Date.now() - startedAt)}: ${reason}` : `Session request closed: ${reason}`);
    this.deps.onStatus(sessionId, 'ended', reason);
    // While it is still starting, open() stops the engine itself.
    const averages = status === 'active' ? await this.stopEngine() : {};
    if (!report) return;
    const payload: SessionEndPayload = { sessionId, ...averages };
    await this.deps.outbox.post(RealtimeEvent.SessionEnd, payload);
  }

  private forget(session: OpenSession): void {
    if (session.idleTimer) clearInterval(session.idleTimer);
    if (this.current === session) this.current = null;
    session.closed.abort();
    this.deps.onChange();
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

  private async endWithProgram(session: OpenSession, program: StartedProgram): Promise<void> {
    const startedAt = Date.now();
    await program.exited;
    const ranLongEnough = Date.now() - startedAt >= (this.deps.minRunMs ?? MIN_RUN_MS);
    if (ranLongEnough && this.current === session) await this.close('the game was closed', true);
  }
}

/** The session was refused here. The message is shown on the website. */
class Refused extends Error {}

const inRange = (value: number | undefined, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
const titleOf = (request: SessionRequestPayload) => request.game?.title ?? 'the desktop of this PC';

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
