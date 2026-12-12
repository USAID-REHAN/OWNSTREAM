import { randomUUID } from 'node:crypto';

export type ApprovalKind = 'session' | 'program' | 'agent';
export type ApprovalAnswer = 'approve' | 'reject';

/** A question the person at this PC has to answer. */
export interface ApprovalView {
  id: string;
  kind: ApprovalKind;
  title: string;
  message: string;
  /** The exact program, or the exact text an agent step will write. */
  detail: string | null;
  expiresAt: string;
}

export interface ApprovalRequest {
  kind: ApprovalKind;
  title: string;
  message: string;
  detail?: string;
  timeoutMs: number;
  signal: AbortSignal;
  /**
   * Called with an answer given at the PC before it counts. Returns a problem in plain words when the
   * answer cannot be used, for example because the website answered first.
   */
  confirm?: (answer: ApprovalAnswer) => Promise<string | null>;
}

export type ApprovalResult = ApprovalAnswer | 'timeout' | 'cancelled';

interface Pending {
  view: ApprovalView;
  confirm?: ApprovalRequest['confirm'];
  answering: boolean;
  finish: (result: ApprovalResult) => void;
}

export interface ApprovalEvents {
  onChange: () => void;
  onAsked: (approval: ApprovalView) => void;
  onClosed: (approval: ApprovalView, result: ApprovalResult) => void;
}

/** The open questions, shown in the window and answered with a button there. */
export class ApprovalDesk {
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly events: ApprovalEvents) {}

  list(): ApprovalView[] {
    return [...this.pending.values()].map((p) => p.view);
  }

  /** Shows a question. resolve() is for an answer that came another way, such as from the website. */
  ask(request: ApprovalRequest): { result: Promise<ApprovalResult>; resolve: (answer: ApprovalAnswer) => void } {
    if (request.signal.aborted) return { result: Promise.resolve('cancelled'), resolve: () => undefined };
    const view: ApprovalView = {
      id: randomUUID(),
      kind: request.kind,
      title: request.title,
      message: request.message,
      detail: request.detail ?? null,
      expiresAt: new Date(Date.now() + request.timeoutMs).toISOString(),
    };
    let finish: Pending['finish'] = () => undefined;
    const result = new Promise<ApprovalResult>((done) => {
      const cancel = () => finish('cancelled');
      const timer = setTimeout(() => finish('timeout'), request.timeoutMs);
      finish = (outcome) => {
        if (!this.pending.delete(view.id)) return;
        clearTimeout(timer);
        request.signal.removeEventListener('abort', cancel);
        this.events.onClosed(view, outcome);
        this.events.onChange();
        done(outcome);
      };
      this.pending.set(view.id, { view, confirm: request.confirm, answering: false, finish });
      request.signal.addEventListener('abort', cancel, { once: true });
    });
    this.events.onAsked(view);
    this.events.onChange();
    return { result, resolve: finish };
  }

  /** The person at the PC pressed a button. Returns a problem in plain words, or null. */
  async answer(id: string, answer: ApprovalAnswer): Promise<string | null> {
    const pending = this.pending.get(id);
    if (!pending) return 'This question is no longer open';
    if (pending.answering) return 'Your answer is already on its way';
    pending.answering = true;
    try {
      const problem = (await pending.confirm?.(answer)) ?? null;
      if (!problem) pending.finish(answer);
      return problem;
    } finally {
      pending.answering = false;
    }
  }
}
