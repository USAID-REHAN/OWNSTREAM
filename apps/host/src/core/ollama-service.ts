import { hasModel, OllamaClient } from './ollama';
import { findOllama, OllamaProgram, RunningOllama } from './ollama-program';

export interface OllamaView {
  state: 'checking' | 'not_installed' | 'not_running' | 'ready' | 'loaded';
  /** The model the app suggests and downloads. */
  model: string;
  modelInstalled: boolean;
  /** Every model on this PC. */
  installed: string[];
  download: { percent: number | null } | null;
  problem: string | null;
}

/** After a start the server needs a moment before it answers. */
const START_WAIT_MS = 30_000;
const START_POLL_MS = 500;
/** A start that failed is not tried again at once, so a broken Ollama is not started every 15 seconds. */
const RETRY_START_MS = 60_000;

/**
 * Watches Ollama for the window, and loads, unloads and downloads models. In AI mode it also starts Ollama
 * when it is installed but not running, so nobody has to start it by hand on the gaming PC. In Play mode
 * the server this app started is ended again, which gives its memory to the game.
 */
export class OllamaService {
  private current: OllamaView;
  private wanted = false;
  private own: RunningOllama | null = null;
  private starting: Promise<void> | null = null;
  private lastStart = -Infinity;
  private pull: AbortController | null = null;
  private preloading: AbortController | null = null;
  /** Models used since the app started, the latest one last. */
  private readonly used = new Set<string>();

  constructor(
    private readonly client: OllamaClient,
    private defaultModel: string,
    private readonly events: { onChange: () => void; log: (text: string) => void },
    private readonly program: OllamaProgram = { find: findOllama },
    private readonly url = 'http://127.0.0.1:11434',
    private readonly timing: { waitMs?: number; pollMs?: number; retryMs?: number } = {},
  ) {
    this.current = { state: 'checking', model: defaultModel, modelInstalled: false, installed: [], download: null, problem: null };
  }

  get view(): OllamaView {
    return this.current;
  }

  /** The person at the PC chose another model on the Settings page. */
  useModel(model: string): void {
    this.defaultModel = model;
    this.update({ model, modelInstalled: hasModel(this.current.installed, model), problem: null });
  }

  noteUsed(model: string): void {
    this.used.delete(model);
    this.used.add(model);
  }

  /** True when Ollama answered. In AI mode a missing server is started. */
  async refresh(): Promise<boolean> {
    try {
      const [installed, loaded] = await Promise.all([this.client.models(), this.client.loaded().catch(() => [])]);
      this.update({ state: loaded.length > 0 ? 'loaded' : 'ready', modelInstalled: hasModel(installed, this.defaultModel), installed: installed.slice(0, 100) });
      return true;
    } catch {
      const path = this.program.find();
      this.update({ state: path ? 'not_running' : 'not_installed', modelInstalled: false, installed: [] });
      if (path && this.wanted) void this.startOwn(path);
      return false;
    }
  }

  /**
   * AI mode wants Ollama running; Play mode does not. Resolves once Ollama answers, or when it cannot be
   * started. Ollama that somebody else started is never ended.
   */
  async want(running: boolean): Promise<void> {
    this.wanted = running;
    if (!running) return this.stopOwn();
    if (!(await this.refresh())) await this.starting;
  }

  private startOwn(path: string): Promise<void> {
    const { start } = this.program;
    if (this.starting || this.own || !start || Date.now() - this.lastStart < (this.timing.retryMs ?? RETRY_START_MS)) return this.starting ?? Promise.resolve();
    this.lastStart = Date.now();
    const work = (async () => {
      let own: RunningOllama;
      try {
        own = start(path, this.url);
      } catch {
        this.events.log('Ollama could not be started. Start it on the PC by hand');
        return;
      }
      this.own = own;
      let gone = false;
      void own.exited.then(() => {
        gone = true;
        if (this.own === own) this.own = null;
      });
      this.update({ state: 'checking' });
      const until = Date.now() + (this.timing.waitMs ?? START_WAIT_MS);
      while (!gone && this.wanted && Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, this.timing.pollMs ?? START_POLL_MS));
        if (await this.client.models().then(() => true, () => false)) {
          this.events.log('Started Ollama for AI mode');
          await this.refresh();
          return;
        }
      }
      this.events.log(gone ? 'Ollama ended right after it was started. Start it on the PC by hand to see why' : 'Ollama did not answer after it was started');
      if (!gone) this.stopOwn();
      await this.refresh();
    })();
    this.starting = work.finally(() => (this.starting = null));
    return this.starting;
  }

  private stopOwn(): void {
    const { own } = this;
    if (!own) return;
    this.own = null;
    own.stop();
    this.events.log('Ended Ollama, so the game has its memory');
  }

  /** Frees the memory of the graphics card before a game starts. */
  async unloadAll(): Promise<void> {
    this.preloading?.abort();
    const loaded = await this.client.loaded().catch(() => []);
    const models = new Set([...this.used, ...loaded]);
    if (models.size === 0) models.add(this.defaultModel);
    await Promise.all([...models].map((model) => this.client.unload(model).catch(() => undefined)));
    await this.refresh();
  }

  /** Loads the model that was used last, so the first question after a game is answered sooner. */
  async preload(): Promise<void> {
    const preloading = (this.preloading = new AbortController());
    const model = [...this.used].at(-1) ?? this.defaultModel;
    await this.client.load(model, preloading.signal).catch(() => undefined);
    if (!preloading.signal.aborted) await this.refresh();
  }

  async downloadModel(): Promise<void> {
    if (this.pull) return;
    const pull = (this.pull = new AbortController());
    const model = this.defaultModel;
    this.update({ download: { percent: null }, problem: null });
    this.events.log(`Downloading the model ${model}`);
    try {
      await this.client.pull(model, (percent) => this.update({ download: { percent } }), pull.signal);
      this.update({ download: null });
      this.events.log(`The model ${model} is ready`);
    } catch (err) {
      const problem = pull.signal.aborted ? null : `The download failed. ${(err as Error).message}`;
      this.update({ download: null, problem });
      if (problem) this.events.log(`The model ${model} could not be downloaded`);
    }
    this.pull = null;
    await this.refresh();
  }

  /** The app is closing: Ollama that it started ends with it. */
  stop(): void {
    this.wanted = false;
    this.preloading?.abort();
    this.pull?.abort();
    this.stopOwn();
  }

  private update(change: Partial<OllamaView>): void {
    const next = { ...this.current, ...change };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    this.events.onChange();
  }
}
