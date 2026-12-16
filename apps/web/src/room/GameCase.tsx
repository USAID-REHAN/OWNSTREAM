import { isTitleCover, smallCover } from '@ownstream/shared';
import { useState } from 'react';
import type { Game } from '@/api/types';

/** The cover of a game as a plastic case. The name is written on it when the picture does not show it. */
export function GameCase({ game: { title, coverUrl } }: { game: Pick<Game, 'title' | 'coverUrl'> }) {
  const [broken, setBroken] = useState<string | null>(null);
  const url = coverUrl === broken ? null : coverUrl;
  return (
    <span className="case" aria-hidden="true">
      <span className="case-front">
        {url && <img src={smallCover(url)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(url)} />}
        {!isTitleCover(url) && <span className="case-name">{title}</span>}
      </span>
    </span>
  );
}
