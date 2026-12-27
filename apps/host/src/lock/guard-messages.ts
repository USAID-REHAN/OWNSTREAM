import type { GuardMode } from './lock-rules';

/** What the app tells the guard. */
export interface ToGuard {
  mode: GuardMode;
  /** The windows of the lock, one for each screen. */
  windows: number[];
}

/**
 * ready: the keyboard and mouse are guarded. failed: Windows did not allow it.
 * touched: somebody pressed a key or a mouse button at the PC. covered: another window or desktop came in front of the lock.
 */
export type FromGuard = 'ready' | 'failed' | 'touched' | 'covered';
