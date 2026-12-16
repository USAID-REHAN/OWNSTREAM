import { paintTheme } from '@ownstream/look';
import type { Stage } from '@ownstream/look/stage';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { preferences } from '@/lib/preferences';
import { useStore } from '@/lib/store';
import { picked, points, room, roomReady } from './room-state';

/** The scene rests when nobody touched the page for this long. */
const REST_AFTER_MS = 45_000;

/**
 * The 3D room behind every page. Its code is big, so it is loaded after the page itself, and every page works
 * without it: then only the light of the theme is left.
 */
export function Room() {
  const { theme, effects } = useStore(preferences);
  const { view, mode, quiet, processorLoad, games, chosen } = useStore(room);
  const holder = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const on = effects !== 'off';

  useLayoutEffect(() => paintTheme(document.documentElement, theme, mode), [theme, mode]);

  useEffect(() => {
    if (!on) return;
    let gone = false;
    let made: Stage | null = null;
    const canvas = document.createElement('canvas');
    void import('@ownstream/look/stage')
      .then(({ Stage }) => {
        if (gone) return;
        holder.current?.append(canvas);
        const start = room.get();
        made = new Stage({
          canvas,
          theme: preferences.get().theme,
          mode: start.mode,
          view: start.view,
          effects: preferences.get().effects === 'still' || start.quiet ? 'still' : 'full',
          restAfterMs: REST_AFTER_MS,
          onPoints: (places) => points.forEach((listener) => listener(places)),
          onPick: (index) => picked.forEach((listener) => listener(index)),
        });
        setStage(made);
        roomReady.set(true);
      })
      // No graphics, or the file could not be loaded. The pages look good without it too.
      .catch(() => canvas.remove());
    return () => {
      gone = true;
      made?.dispose();
      canvas.remove();
      setStage(null);
      roomReady.set(false);
    };
  }, [on]);

  useEffect(() => stage?.setView(view), [stage, view]);
  useEffect(() => stage?.setMode(mode), [stage, mode]);
  useEffect(() => stage?.setTheme(theme), [stage, theme]);
  useEffect(() => stage?.setEffects(effects === 'still' || quiet ? 'still' : 'full'), [stage, effects, quiet]);
  useEffect(() => stage?.setProcessorLoad(processorLoad), [stage, processorLoad]);
  useEffect(() => {
    stage?.choose(chosen);
    stage?.setGames(games);
  }, [stage, games, chosen]);

  return <div ref={holder} aria-hidden="true" data-view={view} className="stage room" />;
}
