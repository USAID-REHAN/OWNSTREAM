import { AgentLogKind, AgentLogLine, AgentRunPayload, AgentTool, MAX_PLAINTEXT_CHARS } from '@ownstream/shared';

/** Why a task ended before the model was done. Only "cancelled" is not reported, because the server already knows. */
export type StopReason = { kind: 'cancelled'; message: string } | { kind: 'stopped'; message: string } | { kind: 'time_limit' };

type Counter = 'listed' | 'read' | 'wrote' | 'ran' | 'refusedByUser' | 'failed';

/** Room for the fields around one log line in an encrypted message. */
const LINE_OVERHEAD = 1_000;

/** One running or waiting task: its log, its clock and what it has done so far. */
export class AgentTask {
  readonly abort = new AbortController();
  readonly clock: TaskClock;
  steps = 0;
  private lines = 0;
  private readonly counts: Record<Counter, number> = { listed: 0, read: 0, wrote: 0, ran: 0, refusedByUser: 0, failed: 0 };
  /** Steps that need no second question: what the user said no to, and notes that are already written. */
  readonly settled = new Map<string, string>();
  /** What was read, by file name. Kept only while the task runs. */
  readonly files = new Map<string, string>();
  /** The names that could not be read. */
  readonly failedReads: string[] = [];
  /** The model was told once that it left files out. */
  toldAboutUnread = false;

  constructor(
    readonly payload: AgentRunPayload,
    private readonly onLine: (line: AgentLogLine) => void,
  ) {
    this.clock = new TaskClock(payload.timeLimitSeconds * 1000, () => this.stop({ kind: 'time_limit' }));
  }

  get id(): string {
    return this.payload.taskId;
  }

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  get stopReason(): StopReason | null {
    return this.signal.aborted ? (this.signal.reason as StopReason) : null;
  }

  stop(reason: StopReason): void {
    if (!this.signal.aborted) this.abort.abort(reason);
  }

  log(kind: AgentLogKind, text: string, extra: { tool?: AgentTool; detail?: string } = {}): void {
    const line: AgentLogLine = { taskId: this.id, seq: this.lines++, at: new Date().toISOString(), kind, text, ...extra };
    this.onLine(fitLine(line));
  }

  count(what: Counter): void {
    this.counts[what] += 1;
  }

  /** True when at least one tool did its work, or the user said no to it. */
  get didSomething(): boolean {
    const { listed, read, wrote, ran, refusedByUser } = this.counts;
    return listed + read + wrote + ran + refusedByUser > 0;
  }

  /**
   * Files were tried and none could be read, so whatever the model writes now would be made up. Looking for
   * the note itself before it is written does not count.
   */
  knowsNothing(note?: string): boolean {
    return this.counts.read === 0 && this.failedReads.some((name) => note === undefined || stem(name) !== stem(note));
  }

  /**
   * What is still missing before the task counts as done, or null. A task that may write or run something is
   * for that; the user ticks those tools on purpose. Other tasks have to read, or at least look.
   */
  get missing(): 'action' | 'reading' | null {
    const { listed, read, wrote, ran, refusedByUser } = this.counts;
    if (this.payload.tools.some((tool) => tool === 'write_note' || tool === 'run_script')) return wrote + ran + refusedByUser > 0 ? null : 'action';
    return read > 0 || (listed > 0 && !this.knowsNothing()) ? null : 'reading';
  }

  /**
   * The sentence that is stored on the server. It only counts what happened: never a file name, file
   * contents or the model's own words.
   */
  summary(): string {
    const { listed, read, wrote, ran, refusedByUser, failed } = this.counts;
    const parts = [
      listed && `looked in ${plural(listed, 'folder')}`,
      read && `read ${plural(read, 'file')}`,
      wrote && `wrote ${plural(wrote, 'note')}`,
      ran && `ran ${plural(ran, 'script')}`,
      refusedByUser && `${plural(refusedByUser, 'step')} not approved`,
      failed && `${plural(failed, 'step')} refused or failed`,
    ].filter(Boolean);
    return `${plural(this.steps, 'step')}${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`;
  }
}

/** The time limit of a task. Waiting for the user does not count. */
export class TaskClock {
  private left: number;
  private startedAt = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    limitMs: number,
    private readonly onTimeUp: () => void,
  ) {
    this.left = limitMs;
  }

  start(): void {
    if (this.timer) return;
    this.startedAt = Date.now();
    this.timer = setTimeout(this.onTimeUp, Math.max(0, this.left));
  }

  pause(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.left -= Date.now() - this.startedAt;
  }
}

/** A log line has to fit into one encrypted message. Only the result of the model can be too long. */
function fitLine(line: AgentLogLine): AgentLogLine {
  let { text, detail } = line;
  while (JSON.stringify({ ...line, text, detail }).length > MAX_PLAINTEXT_CHARS - LINE_OVERHEAD) {
    if (detail && detail.length > text.length) detail = `${detail.slice(0, Math.floor(detail.length * 0.8))}\n[Shortened]`;
    else text = `${text.slice(0, Math.floor(text.length * 0.8))}\n[Shortened]`;
  }
  return detail === undefined ? { ...line, text } : { ...line, text, detail };
}

/** "Trips/plan.md" and "plan.txt" are both "plan". */
const stem = (name: string) => (name.split(/[\\/]/).at(-1) ?? '').replace(/\.[^.]*$/, '').toLowerCase();

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
