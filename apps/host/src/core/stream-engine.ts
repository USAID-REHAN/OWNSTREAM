import type { Picture } from './game-watch';
import { RealtimeEvent, RtcDescriptionPayload, RtcIcePayload, SessionRequestPayload } from '@ownstream/shared';

export type RtcSignal = typeof RealtimeEvent.RtcOffer | typeof RealtimeEvent.RtcIce;

/**
 * Sends the picture and sound of this PC to the browser of one session, and the keyboard and mouse back.
 * start() is called before the game starts, stop() always when the session is over. Between the two,
 * onSignal() gets every rtc:offer and rtc:ice of that session, as the server sent them.
 */
export interface StreamEngine {
  start(session: SessionRequestPayload): Promise<void>;
  /** What the browser may see from now on. Only called in a session with a game. */
  show(picture: Picture): void;
  /** Averages for the session history, when there are any. */
  stop(): Promise<{ avgFps?: number; avgLatencyMs?: number }>;
  onSignal(event: RtcSignal, payload: unknown): void;
}

/** What an engine can do with the rest of the app. */
export interface StreamEngineContext {
  emit(event: typeof RealtimeEvent.RtcAnswer, payload: RtcDescriptionPayload): void;
  emit(event: typeof RealtimeEvent.RtcIce, payload: RtcIcePayload): void;
  /** Ends the session, for example when the browser has been gone for a minute. */
  endSession(reason: string): void;
}

export type StreamEngineFactory = (context: StreamEngineContext) => StreamEngine;

/** Used until the streaming module exists: games start on the PC, but no picture is sent. */
export const noStreamEngine: StreamEngineFactory = () => ({
  start: async () => undefined,
  show: () => undefined,
  stop: async () => ({}),
  onSignal: () => undefined,
});
