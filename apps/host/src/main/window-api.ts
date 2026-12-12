import type { HostCommand, HostState } from '../core/host-state';

/** Things only the Electron app can do, next to the commands of the host itself. */
export type ShellAction =
  | { action: 'minimise' | 'get_ollama' | 'open_scripts' }
  | { action: 'start_with_windows'; enabled: boolean };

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
}

export const Ipc = { State: 'host:state', Ready: 'host:ready', Command: 'host:command', Shell: 'host:shell' } as const;

/** The window is checked like any other input. Returns a clean copy, or null. */
export function parseShellAction(value: unknown): ShellAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const { action, enabled } = value as Record<string, unknown>;
  if (action === 'minimise' || action === 'get_ollama' || action === 'open_scripts') return { action };
  if (action === 'start_with_windows' && typeof enabled === 'boolean') return { action, enabled };
  return null;
}
