import { AGENT_FOLDER, AppMode, isAgentFolder, LoadPart, LoadWatch, RealtimeEvent } from '@ownstream/shared';
import { join } from 'node:path';
import { ActivityLog } from './activity';
import { AgentRunner } from './agent/agent-runner';
import { ScriptLibrary, ScriptOptions } from './agent/scripts';
import { ToolError, Workspace } from './agent/workspace';
import { ApprovalDesk, ApprovalView } from './approvals';
import { ChannelManager } from './channels';
import { ChatService } from './chat';
import type { HostConfig } from './config';
import { ConnectionStatus, ServerConnection } from './connection';
import type { Desktop } from './desktop';
import { gameFolders, GamePlaces } from './games/game-finder';
import { GameLibrary } from './games/library';
import { canHoldGames } from './games/only-games';
import type { HostCommand, HostEvent, HostState, ServerStatus } from './host-state';
import { Game, Launcher, SystemActions } from './launcher';
import { ModeMachine } from './mode-machine';
import { OllamaClient } from './ollama';
import { findOllama, OllamaProgram } from './ollama-program';
import { OllamaService } from './ollama-service';
import { Outbox } from './outbox';
import { PairingFlow } from './pairing';
import { LockScreen, PcLock } from './pc-lock';
import { Preferences, readPreferences, savePreferences } from './preferences';
import { parseConversationId, parseMode } from './payloads';
import { ApiError, DeviceInfo, ServerApi } from './server-api';
import { SessionManager } from './sessions';
import type { StatsSource, SystemStats } from './stats';
import type { HostStore } from './store';
import { noStreamEngine, StreamEngineFactory } from './stream-engine';
import type { TokenVault } from './token-vault';
import { atMost } from './wait';

/** Every wait and limit that tests make shorter. */
export interface HostTimings {
  retryDelaysMs?: number[];
  heartbeatMs?: number;
  ackTimeoutMs?: number;
  connectTimeoutMs?: number;
  slowAfterMs?: number;
  pairingRetryDelaysMs?: number[];
  outboxRetryMs?: number;
  statusRetryMs?: number;
  agentApprovalTimeoutMs?: number;
  sessionRequestTimeoutMs?: number;
  sessionGraceMs?: number;
  watchTickMs?: number;
  idleCheckMs?: number;
  ollamaCheckMs?: number;
}

const noPlaces = async (own: readonly string[]): Promise<GamePlaces> => ({ steam: null, epicManifests: null, gog: [], folders: [...own] });

export interface HostControllerDeps {
  config: HostConfig;
  hostName: string;
  hostOs: string;
  store: HostStore;
  vault: TokenVault;
  /** What locks this PC, and where the hash of the password is kept. Without them the PC cannot be locked. */
  lockScreen?: LockScreen;
  lockVault?: TokenVault;
  stats: StatsSource;
  system: SystemActions;
  idleSeconds: () => number;
  streamEngine?: StreamEngineFactory;
  desktop?: Desktop;
  /** Where games can be on this PC, with the folders of the user. Without it only those folders count. */
  gamePlaces?: (own: readonly string[]) => Promise<GamePlaces>;
  /** Where a game is installed. Only the real PC knows. */
  gameFolder?: (game: Game) => Promise<string | null>;
  /** Tests only: whether Ollama counts as installed. Without ollamaProgram the app never starts Ollama itself. */
  ollamaIsInstalled?: () => boolean;
  /** Finds and starts Ollama on the real PC. */
  ollamaProgram?: OllamaProgram;
  /** Tests only: a temporary folder in place of AGENT_FOLDER, and other scripts. The app never sets these. */
  agentFolder?: string;
  agentScripts?: ScriptOptions;
  onChange?: (state: HostState) => void;
  onEvent?: (event: HostEvent) => void;
  /** The person at the PC has to answer something: bring the window to the front. */
  onAttention?: (approval: ApprovalView) => void;
  timings?: HostTimings;
}

const PAUSED = 'paused';
const DEVICE = 'device';
const LOCKED = 'locked';
const STREAMING_MESSAGE = 'The PC switched to Play mode';
const PAUSED_MESSAGE = 'Sharing was paused on the PC';
/** Saying goodbye to the server must not hold up the person who pressed Pause or Quit. */
const GOODBYE_MS = 4_000;
/** A game gets 15 seconds to close by itself. The website waits a minute for the other mode. */
const GAME_CLOSE_MS = 22_000;

/**
 * The host app without its window: puts the parts together and passes every event to the right one.
 * Electron (src/main) and the headless shell (src/headless.ts) both run exactly this.
 */
export class HostController {
  readonly library: GameLibrary;
  private readonly store: HostStore;
  private readonly activity: ActivityLog;
  private readonly api: ServerApi;
  private readonly connection: ServerConnection;
  private readonly outbox: Outbox;
  private readonly pairing: PairingFlow;
  private readonly modes: ModeMachine;
  private readonly ollama: OllamaService;
  private readonly approvals: ApprovalDesk;
  private readonly channels: ChannelManager;
  private readonly chat: ChatService;
  private readonly agent: AgentRunner;
  private readonly sessions: SessionManager;
  private readonly lock: PcLock;

  private view: HostState['view'] = 'starting';
  private token: string | null = null;
  private paused: boolean;
  /** True from the last goodbye of a pause until the connection is closed. */
  private leaving = false;
  private slow = false;
  private connectionStatus: ConnectionStatus = 'stopped';
  private device: DeviceInfo;
  private preferences: Preferences;
  private readings: SystemStats | null = null;
  private readonly load = new LoadWatch();
  private full: LoadPart[] = [];
  private notice: string | null = null;
  private connectedWaiters: (() => void)[] = [];
  private changeQueued = false;
  private stopped = false;
  private ollamaTimer: NodeJS.Timeout | null = null;
  private lastSeen = '';

  constructor(private readonly deps: HostControllerDeps) {
    const { config, store, timings = {} } = deps;
    this.store = store;
    this.paused = store.setting(PAUSED) === '1';
    this.device = readDevice(store.setting(DEVICE)) ?? { name: deps.hostName, ownerName: null };
    this.preferences = readPreferences(store);
    const changed = () => this.changed();
    const log = (text: string) => this.activity.add(text);

    this.activity = new ActivityLog(store, ({ at, text }) => {
      this.emit({ event: 'activity', at, text });
      this.changed();
    });
    this.api = new ServerApi(config.serverUrl, { slowAfterMs: timings.slowAfterMs, onSlow: (slow) => this.setSlow(slow) });
    this.connection = new ServerConnection(
      {
        serverUrl: config.serverUrl,
        // A heartbeat that still says "ai" while the PC is leaving would bring the next queued task here.
        mode: () => (this.leaving ? 'streaming' : this.modes.current),
        sessionId: () => this.sessions.runningId,
        stats: () => this.readStats(),
        retryDelaysMs: timings.retryDelaysMs,
        heartbeatMs: timings.heartbeatMs,
        ackTimeoutMs: timings.ackTimeoutMs,
        connectTimeoutMs: timings.connectTimeoutMs,
        slowAfterMs: timings.slowAfterMs,
      },
      {
        onStatus: (status) => {
          this.connectionStatus = status;
          this.changed();
        },
        onSlow: (slow) => this.setSlow(slow),
        onConnected: (hello) => this.onConnected(hello),
        onDisconnected: () => this.onDisconnected(),
        onUnpaired: () => void this.onUnpaired(),
        onEvent: (event, payload) => this.route(event, payload),
      },
    );
    const send = (event: string, payload: unknown) => this.connection.send(event, payload);
    this.outbox = new Outbox(send, timings.outboxRetryMs);
    this.pairing = new PairingFlow(
      this.api,
      { hostName: deps.hostName, hostOs: deps.hostOs, retryDelaysMs: timings.pairingRetryDelaysMs },
      {
        onChange: (view) => {
          if (view.status === 'waiting' && view.code && !view.problem) this.emitPairing(view.code, view.expiresAt);
          if (view.status === 'stopped') this.emit({ event: 'pairing_stopped' });
          if (view.problem) this.emit({ event: 'problem', message: view.problem });
          this.changed();
        },
        onPaired: (token) => this.onPaired(token),
      },
    );

    const ollamaClient = new OllamaClient(config.ollamaUrl);
    this.ollama = new OllamaService(
      ollamaClient,
      this.model,
      {
        onChange: () => {
          this.emit({ event: 'ollama', state: this.ollama.view.state, modelInstalled: this.ollama.view.modelInstalled });
          this.changed();
        },
        log,
      },
      deps.ollamaProgram ?? { find: () => ((deps.ollamaIsInstalled ?? (() => findOllama() !== null))() ? 'ollama' : null) },
      config.ollamaUrl,
    );
    this.approvals = new ApprovalDesk({
      onChange: changed,
      onAsked: (approval) => {
        this.emit({ event: 'approval', id: approval.id, kind: approval.kind, title: approval.title });
        if (!this.lock.locked) deps.onAttention?.(approval);
      },
      onClosed: ({ id }, result) => this.emit({ event: 'approval_closed', id, result }),
    });
    this.channels = new ChannelManager(send, {
      refusal: () => this.chatRefusal(),
      onChatRequest: (channel, request) => void this.chat.handle(channel, request),
      onLogRequest: (channel, request) => void this.agent.replay(channel, request),
      onChange: () => {
        this.emit({ event: 'browsers', safetyCodes: this.channels.list().map((c) => c.safetyCode) });
        this.changed();
      },
      log,
    });
    const onModelUsed = (model: string) => this.ollama.noteUsed(model);
    this.chat = new ChatService({ store, ollama: ollamaClient, channels: this.channels, onModelUsed });

    this.agent = new AgentRunner({
      store,
      ollama: ollamaClient,
      scripts: new ScriptLibrary(join(config.dataDir, 'agent_scripts'), deps.agentScripts),
      channels: this.channels,
      approvals: this.approvals,
      outbox: this.outbox,
      model: () => this.model,
      send,
      whenConnected: (signal) => this.whenConnected(signal),
      refusal: () => (this.preferences.agent ? this.chatRefusal() : 'Agent tasks are turned off on the PC'),
      openWorkspace: (folder) => {
        if (!isAgentFolder(folder)) throw new ToolError(`The agent may only work in ${AGENT_FOLDER}`);
        return this.openAgentFolder();
      },
      onModelUsed,
      onStatus: (taskId, status, summary) => this.emit({ event: 'agent', taskId, status, summary }),
      onChange: changed,
      log,
      approvalTimeoutMs: timings.agentApprovalTimeoutMs,
      statusRetryMs: timings.statusRetryMs,
    });

    this.lock = new PcLock({
      screen: (deps.lockVault && deps.lockScreen) ?? null,
      vault: deps.lockVault ?? noVault,
      isPassword: async (password, signal) => {
        if (!this.token) throw new ApiError('This PC is not paired', null);
        return this.api.isPassword(this.token, password, signal);
      },
      remember: (locked) => {
        store.setSetting(LOCKED, locked ? '1' : null);
        this.emit({ event: 'lock', locked });
      },
      onChange: changed,
      log,
    });

    const engine = (deps.streamEngine ?? noStreamEngine)({
      emit: (event: string, payload: object) => void send(event, payload),
      endSession: (reason) => void this.sessions.end(reason),
    });
    const launcher = new Launcher(deps.system, async () => gameFolders(await (deps.gamePlaces ?? noPlaces)(this.preferences.gameFolders)));
    this.library = new GameLibrary({
      api: this.api,
      store,
      token: () => this.token,
      needsPermission: (game) => launcher.needsPermission(game),
      problemWith: (game) => launcher.check(game),
      onChange: changed,
      log,
    });
    this.sessions = new SessionManager({
      store,
      approvals: this.approvals,
      launcher,
      engine,
      outbox: this.outbox,
      send,
      refusal: () => {
        if (this.paused) return 'Sharing is paused on the PC';
        return this.modes.is('streaming') ? null : 'Switch the PC to Play mode first';
      },
      idleSeconds: deps.idleSeconds,
      isLocked: () => this.lock.locked,
      askAlways: () => this.preferences.askEverySession,
      idleLimit: () => this.preferences.idleMinutes,
      onStatus: (sessionId, status, reason) => this.emit({ event: 'session', sessionId, status, reason }),
      onChange: changed,
      log,
      requestTimeoutMs: timings.sessionRequestTimeoutMs,
      desktop: deps.desktop,
      gameFolder: deps.gameFolder ?? (async () => null),
      fitScreen: () => this.preferences.fitScreen,
      graceMs: timings.sessionGraceMs,
      watchTickMs: timings.watchTickMs,
      idleCheckMs: timings.idleCheckMs,
    });

    this.modes = new ModeMachine(
      {
        leaveAi: () => this.leaveAi(),
        leaveStreaming: async () => {
          await atMost(GOODBYE_MS, this.sessions.end('the PC switched to AI mode'));
          // The model does not fit next to a game, also when the session ended just before.
          await atMost(GAME_CLOSE_MS, this.sessions.gameClosed());
        },
        announce: (mode, didChange) => this.announceMode(mode, didChange),
        onChange: changed,
      },
      startMode(this.preferences),
    );
  }

  /** The one folder of the agent. It is made at the start of the app, so there is a place to put files. */
  openAgentFolder(): Workspace {
    return Workspace.open(this.deps.agentFolder ?? AGENT_FOLDER, [this.deps.config.dataDir]);
  }

  // ---- For the shells -----------------------------------------------------------------------------

  async start(): Promise<void> {
    try {
      this.openAgentFolder();
    } catch (err) {
      this.activity.add(err instanceof ToolError ? err.message : 'The agent folder could not be opened');
    }
    // AI mode needs Ollama: it is started here when it is installed but not running.
    void this.ollama.want(this.modes.is('ai'));
    this.ollamaTimer = setInterval(() => void this.ollama.refresh(), this.deps.timings?.ollamaCheckMs ?? 15_000);

    let notice: string | null = null;
    this.token = await this.deps.vault.load().catch(() => {
      notice = 'The saved sign in of this PC could not be read. Please pair it again.';
      return null;
    });
    if (!this.token) {
      this.store.setSetting(LOCKED, null);
      await this.lock.forget();
      return this.startPairing(notice);
    }
    await this.lock.start(this.store.setting(LOCKED) === '1');
    this.view = 'main';
    if (!this.paused) this.connection.start(this.token);
    this.changed();
  }

  /** The app is closing: tell the server what ends with it, then disconnect. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.ollamaTimer) clearInterval(this.ollamaTimer);
    this.pairing.stop();
    this.ollama.stop();
    // Somebody is at the PC and closes only this app, so the game stays.
    await this.endEverything('the app was closed', 'Ownstream Host was closed on the PC', true);
    this.connection.stop();
  }

  get state(): HostState {
    return {
      view: this.view,
      server: this.serverStatus(),
      notice: this.notice,
      pairing: this.pairing.view,
      device: this.device,
      mode: this.modes.current,
      switchingTo: this.modes.switchingTo,
      ollama: this.ollama.view,
      browsers: this.channels.list().map(({ id, safetyCode, openedAt }) => ({ id, safetyCode, openedAt })),
      approvals: this.approvals.list(),
      session: this.sessions.view,
      lock: this.lock.view,
      agent: this.agent.view,
      programs: this.store.allowedPrograms(),
      library: this.library.view,
      readings: this.readings,
      full: this.full,
      preferences: this.preferences,
      activity: this.activity.list(),
    };
  }

  /** Does what a button asks. Returns a problem in plain words, or null. */
  async run(command: HostCommand): Promise<string | null> {
    // The website goes on working, but at the PC itself nothing can be changed.
    if (this.lock.locked && command.cmd !== 'unlock') return 'This PC is locked';
    switch (command.cmd) {
      case 'lock':
        if (!this.token) return 'Pair this PC first';
        // The lock is for a PC the website uses. Without a connection, removing the PC there could not open it either.
        return this.paused ? 'Sharing is paused, so the website could not use the locked PC. Resume sharing first' : this.lock.lock(command.password);
      case 'unlock':
        return this.lock.unlock(command.password);
      case 'mode':
        await this.modes.set(command.mode);
        return null;
      case 'approve':
      case 'reject':
        return this.approvals.answer(command.id, command.cmd);
      case 'pause':
        return this.pause();
      case 'resume':
        return this.resume();
      case 'end_session':
        await atMost(GOODBYE_MS, this.sessions.end('ended on the PC'));
        return null;
      case 'unpair':
        return this.unpair();
      case 'new_code':
        if (this.view === 'pairing') await this.startPairing(null);
        return null;
      case 'download_model':
        void this.ollama.downloadModel();
        return null;
      case 'forget_program':
        this.store.forgetProgram(command.id);
        this.changed();
        return null;
      case 'refresh_games':
        await this.library.refresh();
        return this.library.view.problem;
      case 'add_game':
        return this.library.add(command.game);
      case 'change_game':
        return this.library.change(command.id, command.change);
      case 'remove_game':
        return this.library.remove(command.id);
      case 'clear_activity':
        this.activity.clear();
        this.changed();
        return null;
      case 'set': {
        const known = this.preferences.gameFolders;
        const wrong = command.preferences.gameFolders?.find((folder) => !known.includes(folder) && !canHoldGames(folder));
        if (wrong) return `${wrong} holds more than games. Choose the folder of the game, or a folder with only games in it`;
        this.prefer(command.preferences);
        return null;
      }
    }
  }

  /** The shell caught an error nobody expected. The host goes on, because the user may be far away from this PC. */
  noteUnexpectedError(): void {
    this.activity.add('The app had an unexpected problem and went on. Restart it if something does not work.');
  }

  /** The PC woke up, or the window was opened: check the connection now instead of at the next try. */
  wake(): void {
    this.connection.wake();
    void this.ollama.refresh();
    if (!this.connection.connected) return;
    void this.refreshDevice();
    void this.library.refresh();
  }

  // ---- Pairing ------------------------------------------------------------------------------------

  private async startPairing(notice: string | null): Promise<void> {
    this.view = 'pairing';
    this.notice = notice;
    // The server hands out the token only once, so it has to be clear first that it can be kept.
    if (await this.deps.vault.isAvailable().catch(() => false)) {
      this.pairing.start();
    } else {
      this.notice = 'Windows cannot encrypt the sign in of this PC right now, so it cannot be paired. Sign in to Windows again and restart the app.';
      this.emit({ event: 'problem', message: this.notice });
    }
    this.changed();
  }

  private async onPaired(token: string): Promise<void> {
    try {
      await this.deps.vault.save(token);
    } catch {
      // Without the token this PC would stay on the account as a device that never connects.
      await this.api.unpair(token).catch(() => undefined);
      return this.startPairing('The sign in of this PC could not be saved. Try pairing again.');
    }
    this.token = token;
    this.notice = null;
    this.view = 'main';
    this.setPaused(false);
    this.activity.add('This PC was paired');
    this.emit({ event: 'paired' });
    this.connection.start(token);
    this.changed();
  }

  /** The Unpair button. Only clears this PC once the server has removed it. */
  private async unpair(): Promise<string | null> {
    const token = this.token;
    if (!token) return 'This PC is not paired';
    try {
      await this.api.unpair(token);
    } catch (err) {
      // 401: the server does not know this PC any more, which is what was asked for.
      if (!(err instanceof ApiError) || err.status !== 401) {
        return 'The server could not be reached, so this PC is still paired. Try again, or remove it on the Devices page of the website.';
      }
    }
    if (this.token === token) await this.forgetAccount('This PC was unpaired');
    return null;
  }

  /** host:hello says the token is unknown: the PC was removed on the website, or the account was deleted. */
  private async onUnpaired(): Promise<void> {
    await this.forgetAccount('This PC was unpaired');
  }

  private async forgetAccount(message: string): Promise<void> {
    this.token = null;
    // Also closes the channels. The session would go on for a while without the server.
    this.connection.stop();
    void this.sessions.end('this PC was removed from the account');
    await this.lock.forget();
    await this.deps.vault.clear().catch(() => undefined);
    await atMost(GOODBYE_MS, this.agent.stopAll(message));
    this.outbox.clear();
    this.store.clearAccountData();
    this.library.clear();
    this.store.setSetting(DEVICE, null);
    this.device = { name: this.deps.hostName, ownerName: null };
    this.setPaused(false);
    this.activity.add(message);
    this.emit({ event: 'unpaired', message });
    await this.startPairing(message);
  }

  // ---- Connection ---------------------------------------------------------------------------------

  private onConnected({ deviceId, conversationIds }: { deviceId: string; conversationIds: string[] | null }): void {
    this.emit({ event: 'connected', deviceId });
    this.activity.add('Connected to the Ownstream server');
    if (conversationIds) {
      const removed = this.store.keepOnlyConversations(conversationIds);
      if (removed > 0) this.activity.add(`Deleted the saved messages of ${removed} removed ${removed === 1 ? 'chat' : 'chats'}`);
    }
    this.sessions.serverBack();
    this.outbox.flush();
    this.connectedWaiters.splice(0).forEach((resolve) => resolve());
    void this.refreshDevice();
    void this.library.refresh();
    this.changed();
  }

  /**
   * The server closes the channels of a PC that disconnects, so the PC does the same. A running game goes on
   * for a while, and a running agent task too: after a server restart its result is still welcome.
   */
  private onDisconnected(): void {
    this.emit({ event: 'disconnected' });
    if (!this.paused && this.token) this.activity.add('Lost the connection to the server');
    this.channels.dropAll();
    this.sessions.serverLost();
    this.changed();
  }

  private route(event: string, payload: unknown): void {
    switch (event) {
      case RealtimeEvent.ModeSet: {
        const mode = parseMode(payload);
        if (mode) void this.modes.set(mode);
        return;
      }
      case RealtimeEvent.E2eHello:
        return void this.channels.handleHello(payload);
      case RealtimeEvent.E2eClosed:
        return this.channels.handleClosed(payload);
      case RealtimeEvent.ChatMsg:
        return void this.channels.handleChat(payload);
      case RealtimeEvent.AgentLogFetch:
        return void this.channels.handleLogFetch(payload);
      case RealtimeEvent.ChatPurge: {
        const conversationId = parseConversationId(payload);
        if (conversationId) this.chat.purge(conversationId);
        return;
      }
      case RealtimeEvent.AgentRun:
        return this.agent.handleRun(payload);
      case RealtimeEvent.AgentDecision:
        return this.agent.handleDecision(payload);
      case RealtimeEvent.SessionRequest:
        return void this.sessions.handleRequest(payload);
      case RealtimeEvent.SessionEnd:
        return void this.sessions.handleEnd(payload);
      case RealtimeEvent.RtcOffer:
      case RealtimeEvent.RtcIce:
        return this.sessions.handleSignal(event, payload);
    }
  }

  private whenConnected(signal: AbortSignal): Promise<void> {
    if (this.connection.connected || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      this.connectedWaiters.push(resolve);
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }

  private async refreshDevice(): Promise<void> {
    if (!this.token) return;
    try {
      const device = await this.api.device(this.token);
      if (!this.token) return;
      this.device = device;
      this.store.setSetting(DEVICE, JSON.stringify(device));
      this.emit({ event: 'device', name: device.name, ownerName: device.ownerName });
      this.changed();
    } catch {
      // The names are only for show; the next connection asks again.
    }
  }

  // ---- Mode ---------------------------------------------------------------------------------------

  private chatRefusal(): string | null {
    if (this.paused) return 'Sharing is paused on the PC';
    return this.modes.is('ai') ? null : 'The PC is in Play mode';
  }

  private async leaveAi(): Promise<void> {
    // The server sends the next queued task as soon as one is reported as finished. The report therefore
    // waits until the server knows about the new mode, or every waiting task would fail one by one.
    this.outbox.hold();
    const stopped = [this.chat.cancelAll(STREAMING_MESSAGE), this.agent.stopAll('Stopped: the PC switched to Play mode')];
    await atMost(GOODBYE_MS, Promise.all(stopped));
    this.channels.dropAll();
    await this.ollama.unloadAll();
    await this.ollama.want(false);
  }

  private async announceMode(mode: AppMode, changed: boolean): Promise<void> {
    if (changed) {
      this.activity.add(mode === 'ai' ? 'Switched to AI mode' : 'Switched to Play mode');
      this.emit({ event: 'mode', mode });
    }
    await this.connection.send(RealtimeEvent.ModeChanged, { mode });
    this.outbox.release();
    if (changed) this.prefer({ lastMode: mode });
    if (mode === 'ai') {
      void this.ollama.want(true).then(() => (changed && this.preferences.preloadModel ? this.ollama.preload() : undefined));
    }
  }

  // ---- Pause --------------------------------------------------------------------------------------

  private async pause(): Promise<string | null> {
    if (!this.token) return 'This PC is not paired';
    if (this.paused) return null;
    this.setPaused(true);
    this.activity.add('Sharing paused');
    this.emit({ event: 'paused' });
    await this.endEverything('sharing was paused', PAUSED_MESSAGE);
    // Resume may have been pressed while the server was being told.
    if (this.paused) this.connection.stop();
    this.leaving = false;
    this.changed();
    return null;
  }

  private async resume(): Promise<string | null> {
    if (!this.token || !this.paused) return null;
    this.setPaused(false);
    this.activity.add('Sharing resumed');
    this.emit({ event: 'resumed' });
    this.connection.start(this.token);
    this.changed();
    return null;
  }

  /** Ends the session, the chats and the agent task, and gives the server a moment to hear about it. */
  private async endEverything(sessionReason: string, message: string, keepGame = false): Promise<void> {
    const goodbyes: Promise<unknown>[] = [this.sessions.end(sessionReason, { keepGame })];
    const chats = this.chat.cancelAll(message);
    if (this.agent.view) {
      // Same reason as in leaveAi(): a PC that is about to disconnect must not be sent the next task.
      this.leaving = true;
      this.outbox.hold();
      await atMost(GOODBYE_MS, this.agent.stopAll(message));
      await atMost(GOODBYE_MS, this.connection.send(RealtimeEvent.ModeChanged, { mode: 'streaming' }));
      this.outbox.release();
    }
    await atMost(GOODBYE_MS, chats);
    this.channels.dropAll();
    if (!this.connection.connected) return;
    goodbyes.push(this.outbox.settled());
    await atMost(GOODBYE_MS, Promise.all(goodbyes));
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.store.setSetting(PAUSED, paused ? '1' : null);
  }

  // ---- Preferences --------------------------------------------------------------------------------

  /** The model for agent tasks, and the one that is loaded after a game. */
  private get model(): string {
    return this.preferences.model ?? this.deps.config.defaultModel;
  }

  private prefer(change: Partial<Preferences>): void {
    const before = this.model;
    this.preferences = { ...this.preferences, ...change };
    savePreferences(this.store, this.preferences);
    if (this.model !== before) this.ollama.useModel(this.model);
    this.changed();
  }

  private async readStats(): Promise<SystemStats> {
    this.readings = await this.deps.stats.read();
    this.full = this.load.next({ ...this.readings, mode: this.modes.current });
    this.changed();
    return this.readings;
  }

  // ---- State --------------------------------------------------------------------------------------

  private serverStatus(): ServerStatus {
    if (this.view === 'main' && this.paused) return 'paused';
    if (this.connectionStatus === 'connected') return 'connected';
    if (this.slow) return 'waking';
    return this.connectionStatus === 'waiting' ? 'offline' : 'connecting';
  }

  private setSlow(slow: boolean): void {
    if (this.slow === slow) return;
    this.slow = slow;
    this.changed();
  }

  private emitPairing(code: string, expiresAt: string | null): void {
    if (this.lastSeen === code) return;
    this.lastSeen = code;
    this.emit({ event: 'pairing', code, expiresAt });
  }

  private emit(event: HostEvent): void {
    this.deps.onEvent?.(event);
  }

  /** Many things change together, so the window gets one update for all of them. */
  private changed(): void {
    if (this.changeQueued || !this.deps.onChange) return;
    this.changeQueued = true;
    setImmediate(() => {
      this.changeQueued = false;
      // The window is closing too, and the store may be closed already.
      if (!this.stopped) this.deps.onChange?.(this.state);
    });
  }
}

const noVault: TokenVault = { isAvailable: async () => false, load: async () => null, save: async () => undefined, clear: async () => undefined };

function startMode({ startMode, lastMode }: Preferences): AppMode {
  return startMode === 'last' ? lastMode : startMode;
}

function readDevice(json: string | null): DeviceInfo | null {
  try {
    const value = JSON.parse(json ?? 'null') as Partial<DeviceInfo> | null;
    return typeof value?.name === 'string' ? { name: value.name, ownerName: value.ownerName ?? null } : null;
  } catch {
    return null;
  }
}
