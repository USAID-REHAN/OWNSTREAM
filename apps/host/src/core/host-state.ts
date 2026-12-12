import type { AppMode } from '@ownstream/shared';
import type { AgentView } from './agent/agent-runner';
import type { ApprovalKind, ApprovalResult, ApprovalView } from './approvals';
import type { OllamaView } from './ollama-service';
import type { PairingView } from './pairing';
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
  agent: AgentView | null;
  programs: AllowedProgram[];
  activity: readonly ActivityEntry[];
}

/** What the window and the headless shell can ask the host to do. */
export type HostCommand =
  | { cmd: 'mode'; mode: AppMode }
  | { cmd: 'approve' | 'reject'; id: string }
  | { cmd: 'pause' | 'resume' | 'end_session' | 'unpair' | 'new_code' | 'download_model' }
  | { cmd: 'forget_program'; id: number };

/** Returns a clean copy, or null when the command is not one of the list. */
export function parseCommand(value: unknown): HostCommand | null {
  if (typeof value !== 'object' || value === null) return null;
  const { cmd, mode, id } = value as Record<string, unknown>;
  switch (cmd) {
    case 'mode':
      return mode === 'ai' || mode === 'streaming' ? { cmd, mode } : null;
    case 'approve':
    case 'reject':
      return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? { cmd, id } : null;
    case 'forget_program':
      return typeof id === 'number' && Number.isInteger(id) ? { cmd, id } : null;
    case 'pause':
    case 'resume':
    case 'end_session':
    case 'unpair':
    case 'new_code':
    case 'download_model':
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
  | { event: 'browsers'; safetyCodes: string[] }
  | { event: 'session'; sessionId: string; status: string; reason?: string }
  | { event: 'approval'; id: string; kind: ApprovalKind; title: string }
  | { event: 'approval_closed'; id: string; result: ApprovalResult }
  | { event: 'agent'; taskId: string; status: string; summary?: string }
  | { event: 'ollama'; state: OllamaView['state']; modelInstalled: boolean }
  | { event: 'activity'; at: string; text: string };
