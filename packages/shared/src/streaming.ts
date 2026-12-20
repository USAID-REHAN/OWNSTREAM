/**
 * Built in streaming (bonus module): what travels on the two WebRTC data channels between the browser
 * and the PC (Implementation Plan section 10.5). Every message is one small JSON text.
 */

/** Ordered and reliable: keys, buttons, quality, and ping and pong. */
export const CONTROL_CHANNEL = 'control';
/** Unordered and never repeated: an old mouse move is of no use. */
export const MOVES_CHANNEL = 'moves';

/** The browser sends a ping this often. */
export const PING_EVERY_MS = 1_000;
/** The PC ends the session when it has heard nothing from the browser for this long. */
export const LOST_VIEWER_MS = 60_000;

export interface StreamQuality {
  width: number;
  height: number;
  frameRate: number;
  bitrateKbps: number;
}

/** Used when a session has no quality profile. */
export const DEFAULT_QUALITY: StreamQuality = { width: 1920, height: 1080, frameRate: 60, bitrateKbps: 12_000 };

/** The same limits as the stream_profiles table. */
const LIMITS: Record<keyof StreamQuality, [min: number, max: number]> = {
  width: [640, 3840],
  height: [360, 2160],
  frameRate: [15, 120],
  bitrateKbps: [1_000, 60_000],
};

export type InputMessage =
  /** KeyboardEvent.code, the place of the key on the keyboard, whatever is printed on it. */
  | { type: 'key'; code: string; down: boolean }
  | { type: 'mouse_move'; dx: number; dy: number }
  /** MouseEvent.button: 0 left, 1 middle, 2 right, 3 back, 4 forward. */
  | { type: 'mouse_button'; button: number; down: boolean }
  /** 120 is one step of the wheel; positive scrolls down. */
  | { type: 'wheel'; dy: number }
  /** Lets go of everything that is held down, for example when the browser loses the focus. */
  | { type: 'release' };

export type ViewerMessage = InputMessage | ({ type: 'quality' } & StreamQuality) | { type: 'ping'; t: number };

/**
 * What the PC sends at this moment. "starting": the game has no window yet, so there is no picture.
 * "hidden": the window of the game is minimised. Only a session without a game ever shows the desktop.
 */
export const SHOWN = ['starting', 'game', 'hidden', 'desktop'] as const;
export type Shown = (typeof SHOWN)[number];

export type HostMessage =
  | { type: 'pong'; t: number }
  /** Sent when the control channel opens and after every change. freeGb is set only when the PC is short of memory. */
  | { type: 'shown'; what: Shown; freeGb?: number };

const MAX_MESSAGE_LENGTH = 200;
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** Checks one message from a PC. A newer PC may send more than this website knows. */
export function parseHostMessage(text: unknown): HostMessage | null {
  if (typeof text !== 'string' || text.length > MAX_MESSAGE_LENGTH) return null;
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null) return null;
  const { type, t, what, freeGb } = message;
  if (type === 'pong' && typeof t === 'number') return { type, t };
  const known = SHOWN.find((one) => one === what);
  if (type !== 'shown' || !known) return null;
  return { type, what: known, ...(typeof freeGb === 'number' && freeGb >= 0 ? { freeGb } : {}) };
}

/** Checks one message from a browser. Anything unexpected gives null and is ignored. */
export function parseViewerMessage(text: unknown): ViewerMessage | null {
  if (typeof text !== 'string' || text.length > MAX_MESSAGE_LENGTH) return null;
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null) return null;

  const { type, code, down, dx, dy, button, t } = message;
  switch (type) {
    case 'key':
      return typeof code === 'string' && /^[A-Za-z0-9]{1,24}$/.test(code) && typeof down === 'boolean' ? { type, code, down } : null;
    case 'mouse_move':
      return isInt(dx, -10_000, 10_000) && isInt(dy, -10_000, 10_000) ? { type, dx, dy } : null;
    case 'mouse_button':
      return isInt(button, 0, 4) && typeof down === 'boolean' ? { type, button, down } : null;
    case 'wheel':
      return isInt(dy, -1_200, 1_200) ? { type, dy } : null;
    case 'release':
      return { type };
    case 'ping':
      return typeof t === 'number' && Number.isFinite(t) ? { type, t } : null;
    case 'quality': {
      const quality = {} as StreamQuality;
      for (const key of Object.keys(LIMITS) as (keyof StreamQuality)[]) {
        const value = message[key];
        if (!isInt(value, ...LIMITS[key])) return null;
        quality[key] = value;
      }
      return { type, ...quality };
    }
    default:
      return null;
  }
}
