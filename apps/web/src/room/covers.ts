import { drawCover } from '@ownstream/look';
import type { ShelfGame } from '@ownstream/look/stage';
import { isTitleCover, smallCover } from '@ownstream/shared';
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '@/api/types';

type Shown = Pick<Game, 'id' | 'title' | 'coverUrl'>;

/** Only the cases near the chosen one can be seen, so only their pictures are loaded. */
const NEAR = 7;

const images = new Map<string, Promise<HTMLImageElement | null>>();

/** Loads a cover so that it may be drawn on a canvas. Null when there is none or it cannot be loaded. */
function load(url: string): Promise<HTMLImageElement | null> {
  let image = images.get(url);
  if (!image) {
    image = new Promise((resolve) => {
      const element = new Image();
      element.crossOrigin = 'anonymous';
      element.referrerPolicy = 'no-referrer';
      element.onload = () => resolve(element);
      element.onerror = () => {
        images.delete(url);
        resolve(null);
      };
      element.src = smallCover(url);
    });
    images.set(url, image);
  }
  return image;
}

/** The fronts of the cases for the 3D shelf: first the name on plain plastic, then the picture. */
export function useCaseFronts(games: Shown[], chosen: number, wanted: boolean): ShelfGame[] {
  const [loaded, setLoaded] = useState<Record<string, HTMLImageElement>>({});
  const [fontReady, setFontReady] = useState(false);

  useEffect(() => {
    if (wanted) void document.fonts.load('760 60px "Mona Sans Variable"').finally(() => setFontReady(true));
  }, [wanted]);

  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    games.forEach(({ coverUrl }, i) => {
      if (!coverUrl || Math.abs(i - chosen) > NEAR) return;
      void load(coverUrl).then((image) => {
        if (image && !gone) setLoaded((all) => (all[coverUrl] === image ? all : { ...all, [coverUrl]: image }));
      });
    });
    return () => {
      gone = true;
    };
  }, [games, chosen, wanted]);

  // A case is drawn again only when something on it changed, so the shelf keeps the others.
  const [drawn] = useState(() => new Map<string, { key: string; cover: HTMLCanvasElement }>());
  return useMemo(() => {
    if (!wanted || !fontReady) return [];
    return games.map(({ id, title, coverUrl }) => {
      const image = coverUrl ? loaded[coverUrl] : undefined;
      const key = `${title}|${image?.src ?? ''}`;
      let one = drawn.get(id);
      if (one?.key !== key) {
        one = { key, cover: drawCover({ title, image: image ?? null, hasTitle: isTitleCover(coverUrl) }) };
        drawn.set(id, one);
      }
      return { id, cover: one.cover };
    });
  }, [games, loaded, fontReady, wanted, drawn]);
}
