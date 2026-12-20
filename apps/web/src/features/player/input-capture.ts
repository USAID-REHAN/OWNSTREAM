import type { InputMessage } from '@ownstream/shared';

/** Keys that stay with the browser, so there is always a way out of the game. */
const BROWSER_KEYS = new Set(['F11']);
const WHEEL_STEP = 120;

/**
 * Sends the keyboard and the mouse to the PC while the mouse is locked to the video (Pointer Lock).
 * The user clicks the video to start. Ctrl, Alt and Shift together stop it, and Esc does too unless the browser is
 * in full screen, where the game gets that key.
 */
export class InputCapture {
  private readonly abort = new AbortController();

  constructor(
    private readonly target: HTMLElement,
    private readonly send: (message: InputMessage) => void,
    private readonly onChange: (active: boolean) => void,
  ) {
    const { signal } = this.abort;
    document.addEventListener('pointerlockchange', () => this.lockChanged(), { signal });
    window.addEventListener('blur', () => this.active && this.release(), { signal });
    document.addEventListener('mousemove', (event) => this.active && this.move(event), { signal });
    for (const name of ['mousedown', 'mouseup'] as const) {
      document.addEventListener(name, (event) => this.take(event, { type: 'mouse_button', button: event.button, down: name === 'mousedown' }), { signal });
    }
    for (const name of ['keydown', 'keyup'] as const) {
      document.addEventListener(
        name,
        (event) => {
          if (this.active && event.ctrlKey && event.altKey && event.shiftKey) {
            event.preventDefault();
            return this.stop();
          }
          if (!BROWSER_KEYS.has(event.code) && event.code) this.take(event, { type: 'key', code: event.code, down: name === 'keydown' });
        },
        { signal, capture: true },
      );
    }
    document.addEventListener('wheel', (event) => this.take(event, { type: 'wheel', dy: wheelUnits(event) }), { signal, passive: false });
    document.addEventListener('contextmenu', (event) => this.active && event.preventDefault(), { signal });
  }

  get active(): boolean {
    return document.pointerLockElement === this.target;
  }

  async start(): Promise<void> {
    if (this.active) return;
    this.target.focus();
    try {
      // Without the acceleration of this computer, because the PC adds its own.
      await this.target.requestPointerLock({ unadjustedMovement: true });
    } catch {
      await this.target.requestPointerLock();
    }
  }

  stop(): void {
    if (this.active) document.exitPointerLock();
  }

  dispose(): void {
    this.stop();
    this.abort.abort();
  }

  private lockChanged(): void {
    if (!this.active) this.release();
    this.onChange(this.active);
  }

  /** Nothing may stay pressed on the PC when this page stops listening. */
  private release(): void {
    this.send({ type: 'release' });
  }

  private move(event: MouseEvent): void {
    const dx = Math.round(event.movementX);
    const dy = Math.round(event.movementY);
    if (dx || dy) this.send({ type: 'mouse_move', dx, dy });
  }

  private take(event: Event, message: InputMessage): void {
    if (!this.active) return;
    event.preventDefault();
    this.send(message);
  }
}

/** Browsers report pixels, lines or pages. The PC counts in steps of 120. */
export function wheelUnits({ deltaY, deltaMode }: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  const units = deltaMode === 0 ? deltaY * 1.2 : deltaMode === 1 ? (deltaY / 3) * WHEEL_STEP : Math.sign(deltaY) * WHEEL_STEP;
  return Math.max(-1_200, Math.min(1_200, Math.round(units)));
}
