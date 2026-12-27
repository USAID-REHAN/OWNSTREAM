import type { ThemeName } from '@ownstream/look';

/** What the lock shows. Nothing about chats or games, because anybody can read it. */
export interface LockPage {
  ownerName: string | null;
  theme: ThemeName;
  /** Somebody plays through the website right now. */
  playing: boolean;
  /** The password field is there and has the keyboard. */
  asking: boolean;
  /** The lock opens now. */
  open: boolean;
}

export interface LockApi {
  onPage(show: (page: LockPage) => void): void;
  ready(): void;
  /** Resolves to a problem in plain words, or null when the PC is unlocked. */
  unlock(password: string): Promise<string | null>;
}

export const LockIpc = { Page: 'lock:page', Ready: 'lock:ready', Unlock: 'lock:unlock' } as const;
