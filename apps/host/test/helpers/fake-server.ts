import { AGENT_FOLDER, AgentRunPayload, AppMode, RealtimeAck, RealtimeEvent, SessionRequestPayload, TaskStatus } from '@ownstream/shared';
import { randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server, Socket } from 'socket.io';
// The real checks of the server, so a message it would refuse fails here too.
import { parseE2eHello, parseE2eWelcome, parseHeartbeat, parseHostHello, parseMode, parseSealed } from '../../../server/src/realtime/payloads';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WRONG_TASK = 'Unknown task or wrong status';
const WRONG_SESSION = 'Unknown session or wrong status';

const TASK_MOVES: Record<TaskStatus, TaskStatus[]> = {
  queued: ['running', 'cancelled'],
  running: ['waiting_approval', 'done', 'failed', 'cancelled'],
  waiting_approval: ['running', 'failed', 'cancelled'],
  done: [],
  failed: [],
  cancelled: [],
};

interface Channel {
  id: string;
  host: Socket;
  viewer: Socket;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any) => RealtimeAck | Promise<RealtimeAck>;
const ok = (data: object = {}): RealtimeAck => ({ ok: true, ...data });
const fail = (error: string): RealtimeAck => ({ ok: false, error });

/** A game as the server sends it to the host app. */
export interface SavedGame {
  id: string;
  title: string;
  coverUrl: string | null;
  genres: string[];
  released: string | null;
  launch: string;
  launchTarget: string | null;
}

/**
 * A small copy of the real server: the same events, acknowledgements, status rules and relay, without a
 * database. It keeps everything the host sent, so tests can check that nothing readable left the PC.
 */
export class FakeServer {
  readonly hostId = randomUUID();
  token = `token-${randomUUID()}`;
  /** False after the user removed this PC on the website. */
  paired = true;
  ownerName: string | null = 'Usaid';
  readonly ownerPassword = 'the password of Usaid';
  conversationIds: unknown = [];
  mode: AppMode | null = null;
  host: Socket | null = null;
  hellos = 0;
  /** Overrides the answer to host:hello, or null for the normal one. */
  helloAnswer: (() => RealtimeAck | null) | null = null;
  readonly fromHost: { event: string; payload: unknown }[] = [];
  readonly tasks = new Map<string, { status: TaskStatus; summary: string | null; run: AgentRunPayload }>();
  readonly sessions = new Map<string, { status: string; note: string | null; avgFps?: number }>();
  /** How long after an approval the status of a task changes, as with a real database. */
  statusDelayMs = 0;
  dropAcks = new Set<string>();

  // Pairing
  pairingCodes: { code: string; secret: string; expiresAt: number; claimed: boolean; collected: boolean }[] = [];
  codeLifetimeMs = 300_000;
  pollSeconds = 0.02;
  /** Answers to send instead of the normal one, first come first served. */
  readonly httpErrors: { path: string; status: number; headers?: Record<string, string> }[] = [];
  readonly requests: string[] = [];
  /** The JWTs handed out by POST /api/host/token that are still good. */
  readonly accessTokens = new Set<string>();
  /** false: behave like a server from before POST /api/host/token. */
  tokenRoute = true;
  httpDelayMs = 0;

  private http!: HttpServer;
  private io!: Server;
  private readonly channels = new Map<string, Channel>();

  static async start(port = 0): Promise<FakeServer> {
    const fake = new FakeServer();
    await fake.listen(port);
    return fake;
  }

  async listen(port: number): Promise<void> {
    this.http = createServer((req, res) => void this.handleHttp(req, res));
    this.io = new Server(this.http);
    this.io.of('/realtime').on('connection', (socket) => this.connected(socket));
    await new Promise<void>((ready) => this.http.listen(port, '127.0.0.1', ready));
  }

  get port(): number {
    return (this.http.address() as AddressInfo).port;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    this.http.closeAllConnections();
    await this.io.close();
  }

  // ---- What a test does in place of the website -----------------------------------------------------

  claimCode(code: string): void {
    const row = this.pairingCodes.find((c) => c.code === code);
    if (row) row.claimed = true;
  }

  setMode(mode: AppMode): void {
    this.host?.emit(RealtimeEvent.ModeSet, { mode });
  }

  purge(conversationId: string): void {
    this.host?.emit(RealtimeEvent.ChatPurge, { conversationId });
  }

  addTask(run: Partial<AgentRunPayload> & Pick<AgentRunPayload, 'instruction'>): string {
    const taskId = randomUUID();
    const full: AgentRunPayload = { title: 'Test task', workspaceFolder: AGENT_FOLDER, tools: ['list_files', 'read_file'], maxSteps: 8, timeLimitSeconds: 300, ...run, taskId };
    this.tasks.set(taskId, { status: 'queued', summary: null, run: full });
    this.dispatchNext();
    return taskId;
  }

  /** The website's approve, reject and cancel: the host hears about it before the status changes. */
  async decide(taskId: string, decision: 'approve' | 'reject' | 'cancel'): Promise<void> {
    this.host?.emit(RealtimeEvent.AgentDecision, { taskId, decision });
    if (this.statusDelayMs) await new Promise((r) => setTimeout(r, this.statusDelayMs));
    this.move(taskId, decision === 'cancel' ? 'cancelled' : 'running');
    if (decision === 'cancel') this.dispatchNext();
  }

  requestSession(request: Partial<SessionRequestPayload> = {}): string {
    const sessionId = randomUUID();
    this.sessions.set(sessionId, { status: 'requested', note: null });
    // A game by default: the host refuses a session without one.
    const game = { id: randomUUID(), title: 'Mafia', launch: 'steam' as const, launchTarget: 'steam://rungameid/1030840' };
    const full: SessionRequestPayload = { engine: 'builtin', game, profile: null, needsApproval: false, idleTimeoutMinutes: null, ...request, sessionId };
    this.host?.emit(RealtimeEvent.SessionRequest, full);
    return sessionId;
  }

  endSession(sessionId: string): void {
    this.sessions.get(sessionId)!.status = 'ended';
    this.host?.emit(RealtimeEvent.SessionEnd, { sessionId });
  }

  game(launch: string, launchTarget: string, title = 'Mafia'): SessionRequestPayload['game'] {
    return { id: randomUUID(), title, launch: launch as never, launchTarget };
  }

  /** Every event of one kind the host sent. */
  sent(event: string): unknown[] {
    return this.fromHost.filter((m) => m.event === event).map((m) => m.payload);
  }

  get openChannels(): number {
    return this.channels.size;
  }

  // ---- Realtime ---------------------------------------------------------------------------------------

  private connected(socket: Socket): void {
    const on = (event: string, handler: Handler) => {
      socket.on(event, async (body: unknown, ack?: (answer: RealtimeAck) => void) => {
        if (socket === this.host || event === RealtimeEvent.HostHello) this.fromHost.push({ event, payload: body });
        const answer = await handler(body);
        if (!this.dropAcks.has(event)) ack?.(answer);
      });
    };
    const onHost = (event: string, handler: Handler) => on(event, (body) => (socket === this.host ? handler(body) : fail('Say host:hello first')));

    on(RealtimeEvent.HostHello, (body) => this.hello(socket, body));
    on(RealtimeEvent.ViewerHello, () => ok({ hosts: this.host ? [{ hostId: this.hostId, mode: this.mode }] : [] }));
    on(RealtimeEvent.E2eHello, (body) => {
      const hello = parseE2eHello(body);
      if (!hello || !this.host) return fail('Host is offline');
      if (this.mode !== 'ai') return fail('Switch the host to AI mode first');
      const channel = { id: randomUUID(), host: this.host, viewer: socket };
      this.channels.set(channel.id, channel);
      this.host.emit(RealtimeEvent.E2eHello, { channelId: channel.id, publicKey: hello.publicKey });
      return ok({ channelId: channel.id });
    });
    onHost(RealtimeEvent.E2eWelcome, (body) => {
      const welcome = parseE2eWelcome(body);
      if (!welcome) return fail('Invalid e2e:welcome payload');
      const channel = this.channels.get(welcome.channelId);
      if (!channel || channel.host !== socket) return fail('Unknown channel');
      channel.viewer.emit(RealtimeEvent.E2eWelcome, welcome);
      return ok();
    });
    for (const event of [RealtimeEvent.ChatMsg, RealtimeEvent.AgentLogFetch]) on(event, (body) => this.relay(socket, event, body, 'host'));
    for (const event of [RealtimeEvent.ChatChunk, RealtimeEvent.ChatDone, RealtimeEvent.ChatError, RealtimeEvent.AgentStep]) {
      onHost(event, (body) => this.relay(socket, event, body, 'viewer'));
    }
    onHost(RealtimeEvent.HostHeartbeat, (body) => {
      const beat = parseHeartbeat(body);
      if (!beat) return fail('Invalid host:heartbeat payload');
      this.applyMode(beat.mode);
      return ok();
    });
    onHost(RealtimeEvent.ModeChanged, (body) => {
      const mode = parseMode(body);
      if (!mode) return fail('Invalid mode:changed payload');
      this.applyMode(mode);
      return ok();
    });
    onHost(RealtimeEvent.AgentApproval, (body: { taskId: string; tool: string }) => {
      if (!UUID.test(body.taskId) || !['write_note', 'run_script'].includes(body.tool)) return fail('Invalid agent:approval payload');
      return this.move(body.taskId, 'waiting_approval') ? ok() : fail(WRONG_TASK);
    });
    onHost(RealtimeEvent.AgentDecision, (body: { taskId: string; decision: string }) => {
      if (!['approve', 'reject'].includes(body.decision)) return fail('Invalid agent:decision payload');
      if (this.tasks.get(body.taskId)?.status !== 'waiting_approval') return fail(WRONG_TASK);
      return this.move(body.taskId, 'running') ? ok() : fail(WRONG_TASK);
    });
    onHost(RealtimeEvent.AgentRefused, (body: { taskId: string; reason: string }) => {
      if (!['tool', 'path'].includes(body.reason)) return fail('Invalid agent:refused payload');
      return this.tasks.get(body.taskId)?.status === 'running' ? ok() : fail(WRONG_TASK);
    });
    onHost(RealtimeEvent.AgentFinished, (body: { taskId: string; status: TaskStatus; summary: string }) => {
      if (body.status !== 'done' && body.status !== 'failed') return fail('Invalid agent:finished payload');
      if (!this.move(body.taskId, body.status)) return fail(WRONG_TASK);
      this.tasks.get(body.taskId)!.summary = body.summary;
      // Like the real server: the next task is sent before this report is acknowledged.
      this.dispatchNext();
      return ok();
    });
    onHost(RealtimeEvent.SessionApprove, (body: { sessionId: string }) => this.moveSession(body.sessionId, ['requested'], 'active'));
    onHost(RealtimeEvent.SessionReject, (body: { sessionId: string; reason?: string }) => {
      if (body.reason !== undefined && body.reason.length > 200) return fail('Invalid session:reject payload');
      return this.moveSession(body.sessionId, ['requested'], 'rejected', body.reason ?? null);
    });
    onHost(RealtimeEvent.SessionEnd, (body: { sessionId: string; avgFps?: number; avgLatencyMs?: number }) => {
      if (body.avgFps !== undefined && !(body.avgFps >= 0 && body.avgFps <= 999)) return fail('Invalid session:end payload');
      const answer = this.moveSession(body.sessionId, ['requested', 'active'], 'ended');
      if (answer.ok) this.sessions.get(body.sessionId)!.avgFps = body.avgFps;
      return answer;
    });

    socket.on('disconnect', () => {
      for (const c of this.channels.values()) {
        if (c.host !== socket && c.viewer !== socket) continue;
        this.channels.delete(c.id);
        if (c.viewer === socket) c.host.emit(RealtimeEvent.E2eClosed, { channelId: c.id });
      }
      if (socket === this.host) this.hostLeft();
    });
  }

  private hello(socket: Socket, body: unknown): RealtimeAck {
    this.hellos += 1;
    const special = this.helloAnswer?.();
    if (special) return special;
    const hello = parseHostHello(body);
    if (!hello) return fail('Invalid host:hello payload');
    if (!this.paired || hello.token !== this.token) return fail('Unknown or unpaired device');
    this.host = socket;
    this.mode = hello.mode;
    this.dispatchNext();
    return ok({ deviceId: this.hostId, conversationIds: this.conversationIds });
  }

  /** The real server fails the open task and session of a PC as soon as it disconnects. */
  private hostLeft(): void {
    this.host = null;
    this.mode = null;
    for (const task of this.tasks.values()) if (task.status === 'running' || task.status === 'waiting_approval') task.status = 'failed';
    for (const session of this.sessions.values()) if (session.status === 'requested' || session.status === 'active') session.status = 'failed';
  }

  private relay(from: Socket, event: string, body: unknown, to: 'host' | 'viewer'): RealtimeAck {
    const sealed = parseSealed(body);
    if (!sealed) return fail(`Invalid ${event} payload`);
    const channel = this.channels.get(sealed.channelId);
    if (!channel || channel[to === 'host' ? 'viewer' : 'host'] !== from) return fail('Unknown channel');
    channel[to].emit(event, sealed);
    return ok();
  }

  private applyMode(mode: AppMode): void {
    const changed = this.mode !== mode;
    this.mode = mode;
    if (mode !== 'ai') this.channels.clear();
    if (changed && mode === 'ai') this.dispatchNext();
  }

  private dispatchNext(): void {
    if (!this.host || this.mode !== 'ai') return;
    const all = [...this.tasks.values()];
    if (all.some((t) => t.status === 'running' || t.status === 'waiting_approval')) return;
    const next = all.find((t) => t.status === 'queued');
    if (!next) return;
    next.status = 'running';
    this.host.emit(RealtimeEvent.AgentRun, next.run);
  }

  private move(taskId: string, to: TaskStatus): boolean {
    const task = this.tasks.get(taskId);
    if (!task || !TASK_MOVES[task.status].includes(to)) return false;
    task.status = to;
    return true;
  }

  private moveSession(sessionId: string, from: string[], to: string, note: string | null = null): RealtimeAck {
    if (!UUID.test(sessionId)) return fail('Invalid session payload');
    const session = this.sessions.get(sessionId);
    if (!session || !from.includes(session.status)) return fail(WRONG_SESSION);
    Object.assign(session, { status: to, note });
    return ok();
  }

  // ---- REST -------------------------------------------------------------------------------------------

  readonly games: SavedGame[] = [];
  searchResults: object[] = [];

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = req.url ?? '';
    if (!path.startsWith('/api/')) return;
    this.requests.push(`${req.method} ${path}`);
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    if (this.httpDelayMs) await new Promise((r) => setTimeout(r, this.httpDelayMs));

    const planned = this.httpErrors.findIndex((e) => path.startsWith(e.path) || `${req.method} ${path}`.startsWith(e.path));
    if (planned >= 0) {
      const { status, headers } = this.httpErrors.splice(planned, 1)[0];
      return json(res, status, { statusCode: status, message: 'ThrottlerException: Too Many Requests' }, headers);
    }
    if (req.method === 'POST' && path === '/api/host/pairing-code') {
      const body = JSON.parse(Buffer.concat(parts).toString()) as { hostName?: string };
      if (!body.hostName || body.hostName.length > 60) return json(res, 400, { message: ['hostName must be shorter'] });
      const row = { code: String(Math.floor(Math.random() * 1e6)).padStart(6, '0'), secret: randomUUID(), expiresAt: Date.now() + this.codeLifetimeMs, claimed: false, collected: false };
      this.pairingCodes.push(row);
      return json(res, 201, { code: row.code, pairingSecret: row.secret, expiresAt: new Date(row.expiresAt), pollIntervalSeconds: this.pollSeconds });
    }
    if (path.startsWith('/api/host/pairing-status/')) {
      const row = this.pairingCodes.find((c) => c.code === path.split('/').pop() && c.secret === req.headers['x-pairing-secret']);
      if (!row) return json(res, 404, { message: 'Pairing code not found or expired' });
      if (row.collected) return json(res, 410, { message: 'This pairing code was already used' });
      if (row.claimed) {
        row.collected = true;
        return json(res, 200, { status: 'paired', deviceId: this.hostId, deviceToken: this.token });
      }
      return json(res, 200, row.expiresAt <= Date.now() ? { status: 'expired' } : { status: 'pending', expiresAt: new Date(row.expiresAt) });
    }
    if (req.method === 'POST' && path === '/api/host/token' && this.tokenRoute) {
      if (!this.paired || req.headers.authorization !== `Device ${this.token}`) return json(res, 401, { message: 'Unknown or unpaired device' });
      const jwt = `jwt-${randomUUID()}`;
      this.accessTokens.add(jwt);
      return json(res, 200, { accessToken: jwt, tokenType: 'Bearer', expiresIn: 900 });
    }
    if (req.method === 'POST' && path === '/api/host/password-check') {
      if (!this.paired || !this.authorized(req)) return json(res, 401, { message: 'Unknown or unpaired device' });
      return json(res, 200, { correct: (JSON.parse(Buffer.concat(parts).toString()) as { password: string }).password === this.ownerPassword });
    }
    if (path === '/api/host/device') {
      if (!this.paired || !this.authorized(req)) return json(res, 401, { message: 'Unknown or unpaired device' });
      if (req.method === 'DELETE') {
        this.paired = false;
        this.host?.disconnect(true);
        res.writeHead(204).end();
        return;
      }
      return json(res, 200, { id: this.hostId, name: 'Gaming laptop at home', ownerName: this.ownerName });
    }
    if (path.startsWith('/api/host/games')) return this.handleGames(req, res, path, Buffer.concat(parts).toString());
    return json(res, 404, { message: 'Not found' });
  }

  /** A JWT from POST /api/host/token, or the pairing token itself as older host apps send it. */
  private authorized(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? '';
    return header === `Device ${this.token}` || (header.startsWith('Bearer ') && this.accessTokens.has(header.slice(7)));
  }

  private handleGames(req: IncomingMessage, res: ServerResponse, path: string, text: string): void {
    if (!this.paired || !this.authorized(req)) return json(res, 401, { message: 'Unknown or unpaired device' });
    if (path.startsWith('/api/host/games/search')) return json(res, 200, { results: this.searchResults });
    const body = JSON.parse(text || '{}') as Partial<SavedGame>;
    if (req.method === 'GET') return json(res, 200, { games: this.games });
    if (req.method === 'POST') {
      if (this.games.some((game) => game.title === body.title)) return json(res, 409, { message: `This is already in your library as ${body.title}` });
      const game: SavedGame = { id: randomUUID(), title: 'Untitled', coverUrl: null, genres: ['Action'], released: '2020-09-25', launch: 'exe', launchTarget: null, ...body };
      this.games.push(game);
      return json(res, 201, game);
    }
    const index = this.games.findIndex((game) => path.endsWith(game.id));
    if (index < 0) return json(res, 404, { message: 'Game not found' });
    if (req.method === 'PATCH') return json(res, 200, Object.assign(this.games[index], body));
    this.games.splice(index, 1);
    res.writeHead(204).end();
  }
}

function json(res: ServerResponse, status: number, body: object, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}
