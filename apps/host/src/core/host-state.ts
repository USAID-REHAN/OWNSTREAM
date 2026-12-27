import type { AppMode, LoadPart } from '@ownstream/shared';
import type { AgentView } from './agent/agent-runner';
import type { ApprovalKind, ApprovalResult, ApprovalView } from './approvals';
import { GameChange, LibraryView, NewGame, parseGameChange, parseNewGame } from './games/library';
import type { OllamaView } from './ollama-service';
import type { PairingView } from './pairing';
import type { LockView } from './pc-lock';
import { parsePreferences, Preferences } from './preferences';
import type { SessionView } from './sessions';
import type { ActivityEntry, AllowedProgram } from './store';

export type ServerStatus = 'connected' | 'connecting' | 'waking' | 'offline' | 'paused';

/** Everything the window shows. Sent to it as one object after every change. */
export interface HostState {
  view: 'starting' | 'pairing' | 'main';
  server: ServerStatus;
  /** A message above everything else, such as "This PC was unpaired". */
  notice: string | null;
  pairing: PairingView;
  device: { name: string; ownerName: string | null };
  mode: AppMode;
  switchingTo: AppMode | null;
  ollama: OllamaView;
  browsers: { id: string; safetyCode: string; openedAt: string }[];
  approvals: ApprovalView[];
  session: SessionView | null;
  lock: LockView;
  agent: AgentView | null;
  programs: AllowedProgram[];
  library: LibraryView;
  /** The last readings of this PC in percent, or null before the first one. */
  readings: { cpu: number; gpu: number | null; ram: number } | null;
  /** The parts of this PC that have had no room left for a while. */
  full: LoadPart[];
  preferences: Preferences;
  activity: readonly ActivityEntry[];
}

/** What the window and the headless shell can ask the host to do. */
export type HostCommand =
  | { cmd: 'mode'; mode: AppMode }
  | { cmd: 'approve' | 'reject'; id: string }
  | { cmd: 'pause' | 'resume' | 'end_session' | 'unpair' | 'new_code' | 'download_model' | 'refresh_games' | 'clear_activity' }
  /** The password is asked for only until the app knows it. */
  | { cmd: 'lock'; password: string | null }
  | { cmd: 'unlock'; password: string }
  | { cmd: 'add_game'; game: NewGame }
  | { cmd: 'change_game'; id: string; change: GameChange }
  | { cmd: 'remove_game'; id: string }
  | { cmd: 'set'; preferences: Partial<Preferences> }
  | { cmd: 'forget_program'; id: number };

const MAX_PASSWORD = 200;
const isPassword = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_PASSWORD;
const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);

/** Returns a clean copy, or null when the command is not one of the list. */
export function parseCommand(value: unknown): HostCommand | null {
  if (typeof value !== 'object' || value === null) return null;
  const { cmd, mode, id, game: newGame, change: gameChange, preferences: chosen, password } = value as Record<string, unknown>;
  switch (cmd) {
    case 'mode':
      return mode === 'ai' || mode === 'streaming' ? { cmd, mode } : null;
    case 'approve':
    case 'reject':
    case 'remove_game':
      return isId(id) ? { cmd, id } : null;
    case 'lock':
      if (password === undefined || password === null) return { cmd, password: null };
      return isPassword(password) ? { cmd, password } : null;
    case 'unlock':
      return isPassword(password) ? { cmd, password } : null;
    case 'add_game': {
      const game = parseNewGame(newGame);
      return game && { cmd, game };
    }
    case 'change_game': {
      const change = parseGameChange(gameChange);
      return isId(id) && change ? { cmd, id, change } : null;
    }
    case 'set': {
      const preferences = parsePreferences(chosen);
      return preferences && { cmd, preferences };
    }
    case 'forget_program':
      return typeof id === 'number' && Number.isInteger(id) ? { cmd, id } : null;
    case 'pause':
    case 'resume':
    case 'end_session':
    case 'unpair':
    case 'new_code':
    case 'download_model':
    case 'refresh_games':
    case 'clear_activity':
      return { cmd };
    default:
      return null;
  }
}

/**
 * What happens in the host, one event at a time. The headless shell prints these, so they never hold a
 * secret, chat text, a prompt or file contents.
 */
export type HostEvent =
  | { event: 'pairing'; code: string; expiresAt: string | null }
  | { event: 'pairing_stopped' }
  | { event: 'problem'; message: string }
  | { event: 'paired' }
  | { event: 'unpaired'; message: string }
  | { event: 'connected'; deviceId: string }
  | { event: 'disconnected' }
  | { event: 'device'; name: string; ownerName: string | null }
  | { event: 'mode'; mode: AppMode }
  | { event: 'paused' }
  | { event: 'resumed' }
  | { event: 'lock'; locked: boolean }
  | { event: 'browsers'; safetyCodes: string[] }
  | { event: 'session'; sessionId: string; status: string; reason?: string }
  | { event: 'approval'; id: string; kind: ApprovalKind; title: string }
  | { event: 'approval_closed'; id: string; result: ApprovalResult }
  | { event: 'agent'; taskId: string; status: string; summary?: string }
  | { event: 'ollama'; state: OllamaView['state']; modelInstalled: boolean }
  | { event: 'activity'; at: string; text: string };
