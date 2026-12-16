import type { AppMode } from '@ownstream/shared';

export interface ModeSteps {
  /** AI to streaming: stop chats and the agent task, then free the memory of the model. */
  leaveAi: () => Promise<void>;
  /** Streaming to AI: end the open session. */
  leaveStreaming: () => Promise<void>;
  /** The mode has changed; tell the server. Also called when the PC was already in the asked mode. */
  announce: (mode: AppMode, changed: boolean) => Promise<void>;
  onChange: () => void;
}

/**
 * The two modes of the PC (Implementation Plan section 10.3). A 3 billion parameter model and a game do
 * not fit in one laptop graphics card, so the PC does one or the other. Switches run one after another.
 */
export class ModeMachine {
  private target: AppMode | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly steps: ModeSteps,
    private mode: AppMode = 'ai',
  ) {}

  get current(): AppMode {
    return this.mode;
  }

  /** The mode the PC is switching to, or null. */
  get switchingTo(): AppMode | null {
    return this.target;
  }

  /** True only when the PC is in this mode and not on its way out of it. */
  is(mode: AppMode): boolean {
    return this.mode === mode && (this.target === null || this.target === mode);
  }

  set(mode: AppMode): Promise<void> {
    const work = this.queue.then(() => this.change(mode));
    this.queue = work.catch(() => undefined);
    return work;
  }

  private async change(mode: AppMode): Promise<void> {
    if (mode === this.mode) return this.steps.announce(mode, false);
    this.target = mode;
    this.steps.onChange();
    // Whatever goes wrong on the way out, the PC must not stay stuck between two modes.
    await (mode === 'streaming' ? this.steps.leaveAi() : this.steps.leaveStreaming()).catch(() => undefined);
    this.mode = mode;
    this.target = null;
    this.steps.onChange();
    await this.steps.announce(mode, true);
  }
}
