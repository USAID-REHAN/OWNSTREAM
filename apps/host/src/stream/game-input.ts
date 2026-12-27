import type { InputMessage } from '@ownstream/shared';
import type { Desktop } from '../core/desktop';
import type { GameWindow } from '../core/game-watch';
import type { RemoteInput } from './remote-input';

/** Windows itself listens to these, whatever is in front. */
const NEVER = new Set(['MetaLeft', 'MetaRight', 'PrintScreen']);
const ALT = ['AltLeft', 'AltRight'];
const CONTROL = ['ControlLeft', 'ControlRight'];
const SHIFT = ['ShiftLeft', 'ShiftRight'];
const FOCUS_EVERY_MS = 1_000;

/**
 * Lets the keyboard and mouse of the browser reach the game and nothing else on the PC. Windows sends input to
 * whatever is in front, so that is checked for every single message. When in doubt, nothing is sent.
 */
export class GameInput {
  private game: GameWindow | null = null;
  /** Keys and mouse buttons the game knows as held down. */
  private readonly held = new Set<string>();
  private focusedAt = -Infinity;

  constructor(
    private readonly input: RemoteInput,
    private readonly desktop: Pick<Desktop, 'frontPid' | 'pidUnderPointer' | 'focus'>,
  ) {}

  use(game: GameWindow | null): void {
    if (game?.handle !== this.game?.handle) this.releaseAll();
    this.game = game;
  }

  releaseAll(): void {
    this.held.clear();
    this.input.releaseAll();
  }

  handle(message: InputMessage): void {
    if (message.type === 'release') return this.releaseAll();
    const { game } = this;
    if (!game) return;
    if (!game.pids.has(this.desktop.frontPid())) {
      this.releaseAll();
      return this.bringBack(game);
    }
    if (message.type === 'key') return this.key(message);
    const presses = message.type === 'wheel' || (message.type === 'mouse_button' && message.down);
    // A click goes to the window under the pointer, which can be a message of Windows in front of the game.
    if (presses && !game.pids.has(this.desktop.pidUnderPointer())) return this.bringBack(game);
    if (message.type === 'mouse_button' && !this.follows(`button ${message.button}`, message.down)) return;
    this.input.handle(message);
  }

  private key(message: Extract<InputMessage, { type: 'key' }>): void {
    const { code, down } = message;
    if (NEVER.has(code)) return;
    if (down && code === 'Tab' && ALT.some((key) => this.held.has(key))) return;
    // Together with these Windows opens the Start menu, the Task Manager or another window. Alone it belongs to the game.
    if (down && code === 'Escape') this.letGo([...ALT, ...CONTROL]);
    // Shift and Tab open the overlay of Steam, which has a web browser.
    if (down && code === 'Tab') this.letGo(SHIFT);
    if (this.follows(code, down)) this.input.handle(message);
  }

  private letGo(codes: string[]): void {
    for (const code of codes) if (this.held.delete(code)) this.input.handle({ type: 'key', code, down: false });
  }

  /** Remembers what is held down. False for a release whose press never reached the game. */
  private follows(what: string, down: boolean): boolean {
    if (!down) return this.held.delete(what);
    this.held.add(what);
    return true;
  }

  private bringBack({ handle }: GameWindow): void {
    const now = Date.now();
    if (now - this.focusedAt < FOCUS_EVERY_MS) return;
    this.focusedAt = now;
    this.desktop.focus(handle);
  }
}
