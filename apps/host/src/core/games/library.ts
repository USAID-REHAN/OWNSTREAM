import { LAUNCH_TYPES, LaunchType, launchTargetError } from '@ownstream/shared';
import { ApiError, ServerApi } from '../server-api';
import type { HostStore } from '../store';

/** A game of this PC, as the window shows it. */
export interface LibraryGame {
  id: string;
  title: string;
  coverUrl: string | null;
  genres: string[];
  released: string | null;
  launch: LaunchType;
  /** Null for a game that was saved on the website before games moved to this app. */
  launchTarget: string | null;
}

export interface GameMatch {
  rawgId: number;
  title: string;
  coverUrl: string | null;
  released: string | null;
}

export interface NewGame {
  title?: string;
  rawgId?: number;
  launch: LaunchType;
  launchTarget: string;
}
export type GameChange = Partial<NewGame>;

export interface LibraryView {
  games: LibraryGame[];
  /** False until the list was loaded once. */
  loaded: boolean;
  problem: string | null;
}

export interface GameLibraryDeps {
  api: ServerApi;
  store: HostStore;
  token: () => string | null;
  /** True when the website would need a permission to start this. */
  needsPermission: (game: { id: string; title: string; launch: LaunchType; launchTarget: string }) => boolean;
  /** Why this may not be started on this PC, for example because it is no game. */
  problemWith: (game: { launch: LaunchType; launchTarget: string }) => Promise<string | null>;
  onChange: () => void;
  log: (text: string) => void;
}

const NOT_PAIRED = 'This PC is not paired';

/**
 * The games of this PC. The list itself is saved on the server, so the website can show it, but only this
 * app can change it. Adding a game here is also the permission to start it: the person at the PC chose the
 * program, so they are not asked again when the website starts it.
 */
export class GameLibrary {
  private current: LibraryView = { games: [], loaded: false, problem: null };

  constructor(private readonly deps: GameLibraryDeps) {}

  get view(): LibraryView {
    return this.current;
  }

  find(id: string): LibraryGame | undefined {
    return this.current.games.find((game) => game.id === id);
  }

  async refresh(): Promise<void> {
    const token = this.deps.token();
    if (!token) return;
    try {
      const games = (await this.deps.api.games(token)).map(readGame).filter((game) => game !== null);
      if (this.deps.token() === token) this.show({ games, loaded: true, problem: null });
    } catch (err) {
      this.show({ ...this.current, problem: textOf(err) });
    }
  }

  async search(text: string): Promise<{ results: GameMatch[] } | { problem: string }> {
    const token = this.deps.token();
    if (!token) return { problem: NOT_PAIRED };
    try {
      return { results: (await this.deps.api.searchGames(token, text)).map(readMatch).filter((match) => match !== null) };
    } catch (err) {
      return { problem: textOf(err) };
    }
  }

  /** Returns a problem in plain words, or null. */
  async add(game: NewGame): Promise<string | null> {
    const wrong = launchTargetError(game.launch, game.launchTarget);
    if (wrong) return wrong;
    const twin = this.current.games.find((saved) => saved.launchTarget?.toLowerCase() === game.launchTarget.toLowerCase());
    if (twin) return `This is already in your library as ${twin.title}`;
    const problem = await this.deps.problemWith(game);
    if (problem) return problem;
    return this.save(async (token) => {
      const saved = readGame(await this.deps.api.addGame(token, game));
      if (!saved) return;
      this.allow(saved);
      this.deps.log(`Added ${saved.title} to your games`);
    });
  }

  async change(id: string, change: GameChange): Promise<string | null> {
    const old = this.find(id);
    const { launch = old?.launch, launchTarget } = change;
    // A new name or picture is fine, whatever the game starts with.
    const problem = launch && launchTarget && launchTarget !== old?.launchTarget ? await this.deps.problemWith({ launch, launchTarget }) : null;
    if (problem) return problem;
    return this.save(async (token) => {
      const saved = readGame(await this.deps.api.changeGame(token, id, change));
      if (!saved) return;
      if (old && old.launchTarget !== saved.launchTarget) this.forget(old);
      this.allow(saved);
      this.deps.log(`Changed ${saved.title}`);
    });
  }

  async remove(id: string): Promise<string | null> {
    const game = this.find(id);
    return this.save(async (token) => {
      await this.deps.api.removeGame(token, id);
      if (!game) return;
      this.forget(game);
      this.deps.log(`Removed ${game.title} from your games`);
    });
  }

  /** This PC left the account. */
  clear(): void {
    this.show({ games: [], loaded: false, problem: null });
  }

  private async save(work: (token: string) => Promise<void>): Promise<string | null> {
    const token = this.deps.token();
    if (!token) return NOT_PAIRED;
    try {
      await work(token);
    } catch (err) {
      return textOf(err);
    }
    await this.refresh();
    return null;
  }

  private allow({ id, title, launch, launchTarget }: LibraryGame): void {
    if (launchTarget && this.deps.needsPermission({ id, title, launch, launchTarget })) this.deps.store.allowProgram(launch, launchTarget);
  }

  private forget({ launch, launchTarget }: LibraryGame): void {
    const allowed = this.deps.store.allowedPrograms().find((program) => program.launch === launch && program.target === launchTarget);
    if (allowed) this.deps.store.forgetProgram(allowed.id);
  }

  private show(view: LibraryView): void {
    this.current = view;
    this.deps.onChange();
  }
}

const textOf = (err: unknown): string => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');

type Json = Record<string, unknown>;
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value ? value.slice(0, max) : null);

/** The server is trusted as little as any other sender: only the known fields, with a limit. */
function readGame(value: unknown): LibraryGame | null {
  const { id, title, coverUrl, genres, released, launch, launchTarget } = (value ?? {}) as Json;
  if (typeof id !== 'string' || typeof title !== 'string' || !LAUNCH_TYPES.includes(launch as LaunchType)) return null;
  return {
    id,
    title: title.slice(0, 120),
    coverUrl: text(coverUrl, 1000),
    genres: Array.isArray(genres) ? genres.filter((genre): genre is string => typeof genre === 'string').slice(0, 10) : [],
    released: text(released, 10),
    launch: launch as LaunchType,
    launchTarget: text(launchTarget, 500),
  };
}

function readMatch(value: unknown): GameMatch | null {
  const { rawgId, title, coverUrl, released } = (value ?? {}) as Json;
  if (typeof rawgId !== 'number' || typeof title !== 'string') return null;
  return { rawgId, title: title.slice(0, 120), coverUrl: text(coverUrl, 1000), released: text(released, 10) };
}

/** A game typed or found in the window. Returns a clean copy, or null. */
export function parseNewGame(value: unknown): NewGame | null {
  const change = parseGameChange(value);
  return change?.launch && change.launchTarget && (change.title || change.rawgId) ? { ...change, launch: change.launch, launchTarget: change.launchTarget } : null;
}

export function parseGameChange(value: unknown): GameChange | null {
  if (typeof value !== 'object' || value === null) return null;
  const { title, rawgId, launch, launchTarget } = value as Json;
  const change: GameChange = {};
  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim() || title.length > 120) return null;
    change.title = title.trim();
  }
  if (rawgId !== undefined) {
    if (typeof rawgId !== 'number' || !Number.isInteger(rawgId) || rawgId < 1) return null;
    change.rawgId = rawgId;
  }
  if (launch !== undefined) {
    if (!LAUNCH_TYPES.includes(launch as LaunchType)) return null;
    change.launch = launch as LaunchType;
  }
  if (launchTarget !== undefined) {
    if (typeof launchTarget !== 'string' || !launchTarget.trim() || launchTarget.length > 500) return null;
    change.launchTarget = launchTarget.trim();
  }
  return Object.keys(change).length > 0 ? change : null;
}
