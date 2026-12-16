import { paintTheme } from '@ownstream/look';
import { Stage } from '@ownstream/look/stage';
import type { WindowState } from '../main/window-api';
import { get } from './dom';

/** The scene may move for this long after the last click or key press. Then it rests. */
const REST_AFTER_MS = 12_000;

let stage: Stage | null = null;
let broken = false;
/** What the scene shows now. */
let last = { theme: '', shown: '', effects: '' };

/** The 3D PC in the left part of the window. While somebody plays it stands still and leaves the graphics card alone. */
export function renderRoom({ mode, switchingTo, preferences, session, readings, server }: WindowState): void {
  const shown = switchingTo ?? mode;
  const { theme } = preferences;
  paintTheme(document.documentElement, theme, shown);
  const effects = preferences.effects === 'full' && session !== null ? 'still' : preferences.effects;

  if (effects === 'off' || broken) {
    stage?.dispose();
    stage = null;
    get('scene').hidden = true;
    return;
  }
  if (!stage) {
    // A canvas cannot get a second drawing context after the first one is gone.
    const old = get<HTMLCanvasElement>('scene');
    const canvas = old.cloneNode() as HTMLCanvasElement;
    canvas.hidden = false;
    old.replaceWith(canvas);
    try {
      stage = new Stage({ canvas, theme, mode: shown, view: 'desktop', effects, framesPerSecond: 30, restAfterMs: REST_AFTER_MS });
    } catch {
      broken = true;
      canvas.hidden = true;
      return;
    }
    last = { theme, shown, effects };
  }
  if (last.theme !== theme) stage.setTheme(theme);
  if (last.shown !== shown) stage.setMode(shown);
  if (last.effects !== effects) stage.setEffects(effects);
  last = { theme, shown, effects };
  stage.setProcessorLoad(server === 'connected' && readings ? readings.cpu : null);
}
