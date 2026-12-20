import { DEFAULT_THEME, Effects, EFFECTS, THEME_NAMES, ThemeName } from '@ownstream/look';
import { Store } from './store';

/** Settings of this browser only. Everything that belongs to the account is saved on the server. */
export interface Preferences {
  theme: ThemeName;
  effects: Effects;
  /** The model and the persona of a new chat. Null: the standard model, no persona. */
  chatModel: string | null;
  chatPersonaId: string | null;
  /** True: Enter sends a question. False: Enter starts a new line, and Ctrl and Enter sends. */
  enterSends: boolean;
  /** The quality profile for a game that has none of its own. Null: automatic. */
  streamProfileId: string | null;
  streamSound: boolean;
  /** 0 to 100. */
  streamVolume: number;
  /** Frame rate, delay and speed on top of the picture. */
  streamStats: boolean;
  /** The player takes the whole width of the window. */
  streamWide: boolean;
  notifyAgent: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: DEFAULT_THEME,
  effects: 'full',
  chatModel: null,
  chatPersonaId: null,
  enterSends: true,
  streamProfileId: null,
  streamSound: true,
  streamVolume: 100,
  streamStats: false,
  streamWide: false,
  notifyAgent: false,
};

const KEY = 'ownstream.settings';

/** Reads saved settings. A value that is missing or not known to this version gets its default. */
export function parsePreferences(text: string | null): Preferences {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    if (value && typeof value === 'object') saved = value as Record<string, unknown>;
  } catch {
    // Somebody changed the storage by hand: start again with the defaults.
  }
  const d = DEFAULT_PREFERENCES;
  const bool = (value: unknown, or: boolean) => (typeof value === 'boolean' ? value : or);
  const textOrNull = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length <= 60 ? value : null);
  const oneOf = <T extends string>(all: readonly T[], value: unknown, or: T) => all.find((one) => one === value) ?? or;
  return {
    theme: oneOf(THEME_NAMES, saved.theme, d.theme),
    effects: oneOf(EFFECTS, saved.effects, d.effects),
    chatModel: textOrNull(saved.chatModel),
    chatPersonaId: textOrNull(saved.chatPersonaId),
    enterSends: bool(saved.enterSends, d.enterSends),
    streamProfileId: textOrNull(saved.streamProfileId),
    streamSound: bool(saved.streamSound, d.streamSound),
    streamVolume: typeof saved.streamVolume === 'number' && saved.streamVolume >= 0 && saved.streamVolume <= 100 ? saved.streamVolume : d.streamVolume,
    streamStats: bool(saved.streamStats, d.streamStats),
    streamWide: bool(saved.streamWide, d.streamWide),
    notifyAgent: bool(saved.notifyAgent, d.notifyAgent),
  };
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // Storage is blocked in some private windows.
  }
}

export const preferences = new Store<Preferences>(parsePreferences(read()));

export function setPreferences(change: Partial<Preferences>): void {
  preferences.set((current) => ({ ...current, ...change }));
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences.get()));
  } catch {
    // The settings then last until the tab is closed.
  }
}

// A change in one tab counts in the other tabs too.
window.addEventListener('storage', (event) => {
  if (event.key === KEY) preferences.set(parsePreferences(event.newValue));
});
