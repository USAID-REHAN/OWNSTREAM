import type { ActivityEntry, HostStore } from './store';

const SHOWN = 100;

/**
 * The list the person at the PC sees under "Activity log". Callers pass plain sentences about what
 * happened; never message text, prompts or file contents.
 */
export class ActivityLog {
  private entries: ActivityEntry[];

  constructor(
    private readonly store: HostStore,
    private readonly onAdd: (entry: ActivityEntry) => void = () => undefined,
  ) {
    this.entries = store.activity(SHOWN);
  }

  add(text: string): void {
    const entry = this.store.addActivity(new Date().toISOString(), text);
    this.entries = [entry, ...this.entries].slice(0, SHOWN);
    this.onAdd(entry);
  }

  clear(): void {
    this.store.clearActivity();
    this.entries = [];
  }

  /** Newest first. */
  list(): readonly ActivityEntry[] {
    return this.entries;
  }
}
