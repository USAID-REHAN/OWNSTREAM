import type { RealtimeAck } from '@ownstream/shared';
import { NO_ANSWER, NOT_CONNECTED } from './connection';
import { wait } from './wait';

interface Report {
  event: string;
  payload: unknown;
  /** How often a refusal is tried again before the report is dropped. */
  retries: number;
  done: () => void;
}

/**
 * Reports the server has to receive: that a task finished or a session ended. Each one is kept until
 * the server answers it, also across a lost connection.
 */
export class Outbox {
  private readonly reports = new Map<Report, Promise<void>>();
  private readonly sending = new Set<Report>();
  private held = false;

  constructor(
    private readonly send: (event: string, payload: unknown) => Promise<RealtimeAck>,
    private readonly retryDelayMs = 1_000,
  ) {}

  /**
   * Resolves once the server has answered. retries is for a refusal that can be a matter of milliseconds:
   * the server tells the host about an approval just before it changes the status of the task.
   */
  post(event: string, payload: unknown, retries = 0): Promise<void> {
    let done: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (done = resolve));
    const report: Report = { event, payload, retries, done };
    this.reports.set(report, answered);
    void this.deliver(report);
    return answered;
  }

  /** Resolves when nothing is waiting any more. */
  async settled(): Promise<void> {
    await Promise.all(this.reports.values());
  }

  /** Forgets everything, when this PC leaves the account the reports belong to. */
  clear(): void {
    for (const report of this.reports.keys()) report.done();
    this.reports.clear();
  }

  /** Tries everything that is still waiting, after the connection is back. */
  flush(): void {
    for (const report of this.reports.keys()) void this.deliver(report);
  }

  /** Keeps reports back, for example until the server knows about a mode change. */
  hold(): void {
    this.held = true;
  }

  release(): void {
    this.held = false;
    this.flush();
  }

  get size(): number {
    return this.reports.size;
  }

  private async deliver(report: Report): Promise<void> {
    if (this.held || this.sending.has(report)) return;
    this.sending.add(report);
    while (this.reports.has(report)) {
      const ack = await this.send(report.event, report.payload);
      // Sent again by flush() when the connection is back.
      if (!ack.ok && ack.error === NOT_CONNECTED) break;
      const refused = !ack.ok && ack.error !== NO_ANSWER;
      if (ack.ok || (refused && report.retries-- <= 0)) {
        this.reports.delete(report);
        report.done();
        break;
      }
      await wait(this.retryDelayMs);
    }
    this.sending.delete(report);
  }
}
