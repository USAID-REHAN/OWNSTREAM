import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { hasModel, OllamaClient } from './ollama';

export interface OllamaView {
  state: 'checking' | 'not_installed' | 'not_running' | 'ready' | 'loaded';
  /** The model the app suggests and downloads. */
  model: string;
  modelInstalled: boolean;
  download: { percent: number | null } | null;
  problem: string | null;
}

/** Watches Ollama for the window, and loads, unloads and downloads models. */
export class OllamaService {
  private current: OllamaView;
  private pull: AbortController | null = null;
  private preloading: AbortController | null = null;
  /** Models used since the app started, the latest one last. */
  private readonly used = new Set<string>();

  constructor(
    private readonly client: OllamaClient,
    private readonly defaultModel: string,
    private readonly events: { onChange: () => void; log: (text: string) => void },
    private readonly isInstalled: () => boolean = ollamaIsInstalled,
  ) {
    this.current = { state: 'checking', model: defaultModel, modelInstalled: false, download: null, problem: null };
  }

  get view(): OllamaView {
    return this.current;
  }

  noteUsed(model: string): void {
    this.used.delete(model);
    this.used.add(model);
  }

  async refresh(): Promise<void> {
    try {
      const [installed, loaded] = await Promise.all([this.client.models(), this.client.loaded().catch(() => [])]);
      this.update({ state: loaded.length > 0 ? 'loaded' : 'ready', modelInstalled: hasModel(installed, this.defaultModel) });
    } catch {
      this.update({ state: this.isInstalled() ? 'not_running' : 'not_installed', modelInstalled: false });
    }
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
    this.update({ download: { percent: null }, problem: null });
    this.events.log(`Downloading the model ${this.defaultModel}`);
    try {
      await this.client.pull(this.defaultModel, (percent) => this.update({ download: { percent } }), pull.signal);
      this.update({ download: null });
      this.events.log(`The model ${this.defaultModel} is ready`);
    } catch (err) {
      const problem = pull.signal.aborted ? null : `The download failed. ${(err as Error).message}`;
      this.update({ download: null, problem });
      if (problem) this.events.log(`The model ${this.defaultModel} could not be downloaded`);
    }
    this.pull = null;
    await this.refresh();
  }

  stop(): void {
    this.preloading?.abort();
    this.pull?.abort();
  }

  private update(change: Partial<OllamaView>): void {
    const next = { ...this.current, ...change };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    this.events.onChange();
  }
}

/** Looks in the places the Ollama installer uses, then on the PATH. */
function ollamaIsInstalled(): boolean {
  const file = process.platform === 'win32' ? 'ollama.exe' : 'ollama';
  const folders = [
    ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Programs', 'Ollama')] : []),
    ...(process.env.ProgramFiles ? [join(process.env.ProgramFiles, 'Ollama')] : []),
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean),
  ];
  return folders.some((folder) => existsSync(join(folder, file)));
}
