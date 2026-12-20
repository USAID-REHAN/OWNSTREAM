import { DEFAULT_THEME, Effects, EFFECTS, THEME_NAMES, ThemeName } from '@ownstream/look';
import type { AppMode } from '@ownstream/shared';
import type { HostStore } from './store';

export const START_MODES = ['ai', 'streaming', 'last'] as const;
export type StartMode = (typeof START_MODES)[number];

/** The choices of the person at this PC, on the Settings page of the app. Kept on this PC only. */
export interface Preferences {
  theme: ThemeName;
  effects: Effects;
  /** The mode the PC is in after the app starts. */
  startMode: StartMode;
  lastMode: AppMode;
  /** Windows notifications when somebody has to answer a question. */
  notifications: boolean;
  /** Closing the window keeps the app running next to the clock. Otherwise closing it ends the app. */
  closeToTray: boolean;
  /** Windows does not put the PC to sleep while the website can reach it. */
  keepAwake: boolean;
  /** Every session is asked for at the PC, also when the website has no rule for that. */
  askEverySession: boolean;
  /** Ends a session that nobody uses. Null leaves it to the rules on the website. */
  idleMinutes: number | null;
  /** Null means the model the app suggests. */
  model: string | null;
  /** Loads the model right after a game, so the first answer comes sooner. */
  preloadModel: boolean;
  /** The website may give the agent tasks on this PC. */
  agent: boolean;
  /** The screen gets the size of the stream while somebody plays, and the game fills it. */
  fitScreen: boolean;
  /** The website may open the whole desktop, not only games. */
  shareDesktop: boolean;
  /** More folders to look for games in, next to the usual places. */
  gameFolders: string[];
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: DEFAULT_THEME,
  effects: 'full',
  startMode: 'ai',
  lastMode: 'ai',
  notifications: true,
  closeToTray: true,
  keepAwake: false,
  askEverySession: false,
  idleMinutes: null,
  model: null,
  preloadModel: true,
  agent: true,
  fitScreen: true,
  shareDesktop: false,
  gameFolders: [],
};

const KEY = 'preferences';
export const IDLE_CHOICES = [10, 30, 60] as const;
export const MAX_GAME_FOLDERS = 10;
export const MODEL_NAME = /^[A-Za-z0-9._:/-]{1,60}$/;

const oneOf = (list: readonly unknown[]) => (value: unknown) => list.includes(value);
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isFolder = (value: unknown) => typeof value === 'string' && value.length <= 240 && /^[A-Za-z]:\\/.test(value);

const CHECKS: { [K in keyof Preferences]: (value: unknown) => boolean } = {
  theme: oneOf(THEME_NAMES),
  effects: oneOf(EFFECTS),
  startMode: oneOf(START_MODES),
  lastMode: oneOf(['ai', 'streaming']),
  notifications: isBoolean,
  closeToTray: isBoolean,
  keepAwake: isBoolean,
  askEverySession: isBoolean,
  idleMinutes: oneOf([null, ...IDLE_CHOICES]),
  model: (value) => value === null || (typeof value === 'string' && MODEL_NAME.test(value)),
  preloadModel: isBoolean,
  agent: isBoolean,
  fitScreen: isBoolean,
  shareDesktop: isBoolean,
  gameFolders: (value) => Array.isArray(value) && value.length <= MAX_GAME_FOLDERS && value.every(isFolder),
};

/** Only the known settings with a value that fits. Null when there is nothing left or something does not fit. */
export function parsePreferences(value: unknown): Partial<Preferences> | null {
  if (typeof value !== 'object' || value === null) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || !entries.every(([key, v]) => Object.hasOwn(CHECKS, key) && CHECKS[key as keyof Preferences](v))) return null;
  return Object.fromEntries(entries) as Partial<Preferences>;
}

export function readPreferences(store: HostStore): Preferences {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(store.setting(KEY) ?? '{}') ?? {}) as Record<string, unknown>;
  } catch {
    // A damaged setting is replaced the next time something is changed.
  }
  // One setting that an older or newer version wrote differently must not reset all the others.
  const good = Object.entries(saved).filter(([key, value]) => parsePreferences({ [key]: value }) !== null);
  return { ...DEFAULT_PREFERENCES, ...Object.fromEntries(good) };
}

export function savePreferences(store: HostStore, preferences: Preferences): void {
  store.setSetting(KEY, JSON.stringify(preferences));
}
