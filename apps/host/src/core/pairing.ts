import { ApiError, PairingCode, ServerApi } from './server-api';
import { wait } from './wait';

export interface PairingView {
  status: 'starting' | 'waiting' | 'stopped';
  code: string | null;
  /** When the code stops working, by the clock of this PC. */
  expiresAt: string | null;
  /** A problem to show under the code, in plain words. */
  problem: string | null;
}

export interface PairingOptions {
  hostName: string;
  hostOs: string;
  /** After this many codes that nobody used, the app waits for a button press. */
  maxUnclaimedCodes?: number;
  /** Waits after a failed request; the last one repeats. */
  retryDelaysMs?: number[];
}

export interface PairingEvents {
  onChange: (view: PairingView) => void;
  onPaired: (deviceToken: string) => Promise<void>;
}

/** After a claim the server gives the host two more minutes to collect its token. */
const PICKUP_WINDOW_MS = 2 * 60_000;

/**
 * Pairing (Implementation Plan section 10.2): shows a six digit code and asks the server every few
 * seconds whether the user has typed it on the website.
 */
export class PairingFlow {
  private abort: AbortController | null = null;
  private current: PairingView = { status: 'starting', code: null, expiresAt: null, problem: null };

  constructor(
    private readonly api: ServerApi,
    private readonly options: PairingOptions,
    private readonly events: PairingEvents,
  ) {}

  get view(): PairingView {
    return this.current;
  }

  start(): void {
    this.stop();
    const abort = new AbortController();
    this.abort = abort;
    this.show({ status: 'starting', code: null, expiresAt: null, problem: null });
    void this.run(abort.signal);
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
  }

  private async run(signal: AbortSignal): Promise<void> {
    const limit = this.options.maxUnclaimedCodes ?? 3;
    for (let used = 0; used < limit; used++) {
      const code = await this.newCode(signal);
      if (!code) return;
      const token = await this.waitForClaim(code, signal);
      if (signal.aborted) return;
      if (token) return this.events.onPaired(token);
    }
    this.show({ status: 'stopped', code: null, expiresAt: null, problem: null });
  }

  /** Asks until it gets a code. Returns null only when pairing was stopped. */
  private async newCode(signal: AbortSignal): Promise<PairingCode | null> {
    for (let failures = 0; !signal.aborted; failures++) {
      try {
        const code = await this.api.createPairingCode(this.options.hostName, this.options.hostOs, signal);
        if (signal.aborted) return null;
        const expiresAt = new Date(Date.now() + code.validForMs).toISOString();
        this.show({ status: 'waiting', code: code.code, expiresAt, problem: null });
        return code;
      } catch (err) {
        if (signal.aborted) return null;
        this.show({ status: 'starting', code: null, expiresAt: null, problem: explain(err) });
        await wait(this.delayAfter(err, failures), signal);
      }
    }
    return null;
  }

  /** The device token once the user typed the code, or null when the code is no longer any use. */
  private async waitForClaim(code: PairingCode, signal: AbortSignal): Promise<string | null> {
    const giveUpAt = Date.now() + code.validForMs + PICKUP_WINDOW_MS;
    const pollDelay = code.pollIntervalSeconds * 1000;
    let failures = 0;
    let delay = pollDelay;
    while (!signal.aborted && Date.now() < giveUpAt) {
      await wait(delay, signal);
      if (signal.aborted) return null;
      try {
        const status = await this.api.pairingStatus(code.code, code.pairingSecret, signal);
        if (status.status === 'paired') return status.deviceToken;
        if (status.status === 'expired') return null;
        failures = 0;
        delay = pollDelay;
        if (this.current.problem) this.show({ ...this.current, problem: null });
      } catch (err) {
        if (signal.aborted) return null;
        if (err instanceof ApiError && (err.status === 404 || err.status === 410)) return null;
        delay = Math.max(pollDelay, this.delayAfter(err, failures++));
        this.show({ ...this.current, problem: explain(err) });
      }
    }
    return null;
  }

  private delayAfter(err: unknown, failures: number): number {
    if (err instanceof ApiError && err.retryAfterSeconds) return err.retryAfterSeconds * 1000;
    const delays = this.options.retryDelaysMs ?? [5_000, 10_000, 20_000, 30_000];
    return delays[Math.min(failures, delays.length - 1)];
  }

  private show(view: PairingView): void {
    this.current = view;
    this.events.onChange(view);
  }
}

function explain(err: unknown): string {
  if (!(err instanceof ApiError) || err.status === null) return 'The Ownstream server cannot be reached. Trying again soon.';
  if (err.status === 429) return 'Too many tries in a short time. Trying again in a moment.';
  if (err.status >= 500) return 'The Ownstream server has a problem. Trying again soon.';
  return `${err.message}. Trying again soon.`;
}
