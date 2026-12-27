import { isCoverUrl } from '@ownstream/shared';
import type { FoundGame } from '../core/games/game-finder';
import type { GameMatch } from '../core/games/library';
import type { HostCommand, HostState } from '../core/host-state';

/** Things only the Electron app can do, next to the commands of the host itself. */
export type ShellAction =
  | { action: 'get_ollama' | 'open_agent_folder' | 'open_data' | 'open_website' }
  | { action: 'start_with_windows'; enabled: boolean };

/** Questions of the window that get an answer with data. */
export type HostQuery =
  | { ask: 'find_games' | 'choose_game' | 'choose_folder' }
  | { ask: 'read_file'; path: string }
  | { ask: 'search'; text: string }
  | { ask: 'cover'; url: string };

type Problem = { problem: string };

export interface HostAnswers {
  find_games: FoundGame[];
  /** Null when the person closed the window of Windows without a choice. */
  choose_game: FoundGame | Problem | null;
  choose_folder: string | null;
  read_file: FoundGame | Problem;
  search: { results: GameMatch[] } | Problem;
  /** The picture itself, because the page may not load anything from the internet. */
  cover: string | null;
}

/** Everything the window shows. */
export interface WindowState extends HostState {
  version: string;
  /** Null when it cannot be changed, as during development. */
  startWithWindows: boolean | null;
}

/** The only connection between the window and the rest of the app (see preload.ts). */
export interface WindowApi {
  onState(show: (state: WindowState) => void): void;
  /** Asks for the first state once the page is ready. */
  ready(): void;
  /** Resolves to a problem in plain words, or null. */
  command(command: HostCommand): Promise<string | null>;
  shell(action: ShellAction): Promise<string | null>;
  ask<Q extends HostQuery>(query: Q): Promise<HostAnswers[Q['ask']]>;
  /** Where a file that was dropped on the window is on this PC. */
  pathOf(file: File): string;
}

export const Ipc = { State: 'host:state', Ready: 'host:ready', Command: 'host:command', Shell: 'host:shell', Ask: 'host:ask' } as const;

const SIMPLE_ACTIONS = ['get_ollama', 'open_agent_folder', 'open_data', 'open_website'] as const;

/** The window is checked like any other input. Returns a clean copy, or null. */
export function parseShellAction(value: unknown): ShellAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const { action, enabled } = value as Record<string, unknown>;
  const simple = SIMPLE_ACTIONS.find((name) => name === action);
  if (simple) return { action: simple };
  if (action === 'start_with_windows' && typeof enabled === 'boolean') return { action, enabled };
  return null;
}

export function parseQuery(value: unknown): HostQuery | null {
  if (typeof value !== 'object' || value === null) return null;
  const { ask, path, text, url } = value as Record<string, unknown>;
  switch (ask) {
    case 'find_games':
    case 'choose_game':
    case 'choose_folder':
      return { ask };
    case 'read_file':
      return typeof path === 'string' && /^[A-Za-z]:\\/.test(path) && path.length <= 500 ? { ask, path } : null;
    case 'search':
      return typeof text === 'string' && text.trim() ? { ask, text: text.trim().slice(0, 100) } : null;
    case 'cover':
      return typeof url === 'string' && isCoverUrl(url) ? { ask, url } : null;
    default:
      return null;
  }
}
