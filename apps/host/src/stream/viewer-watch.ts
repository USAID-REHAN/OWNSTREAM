import { LOST_VIEWER_MS } from '@ownstream/shared';

/** The browser tries three times for 20 seconds. Then somebody has to read the message and press its button. */
export const FIRST_CONTACT_MS = 180_000;

/**
 * The safety rule of section 10.3: when the browser is gone, the PC must not keep sending its screen and
 * waiting for input. Calls onLost once when nothing was heard in time.
 */
export class ViewerWatch {
  private timer: NodeJS.Timeout | null = null;
  private heardBefore = false;

  constructor(private readonly onLost: (reason: string) => void) {
    this.wait(FIRST_CONTACT_MS);
  }

  /** Call this for every message from the browser. */
  heard(): void {
    if (!this.timer) return;
    this.heardBefore = true;
    this.wait(LOST_VIEWER_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private wait(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onLost(this.heardBefore ? `the browser was gone for ${LOST_VIEWER_MS / 1000} seconds` : 'no browser connected to the stream');
    }, ms);
  }
}
