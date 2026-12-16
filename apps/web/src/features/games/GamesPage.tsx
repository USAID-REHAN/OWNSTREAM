import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useGames, useResource, useSessions } from '@/api/hooks';
import type { Game } from '@/api/types';
import { cx, formatAgo } from '@/lib/format';
import { HOST_DOWNLOAD_URL } from '@/lib/links';
import { useCurrentPc } from '@/realtime/host-selection';
import { useCaseFronts } from '@/room/covers';
import { GameCase } from '@/room/GameCase';
import { useRoomReady, useRoomView, useShelf } from '@/room/room-state';
import { StartSessionDialog } from '@/sessions/StartSessionDialog';
import { Button, buttonClass, IconButton } from '@/ui/controls';
import { ErrorNotice, Loading, toastError } from '@/ui/feedback';
import { GUTTER, useTitle } from '@/ui/layout';
import { GameDialog } from './GameDialog';

const NONE: Game[] = [];
const details = (game: Game) => [game.genres[0], game.released?.slice(0, 4)].filter(Boolean).join(', ');

/** The games stand on a shelf in the 3D room, and all of them are listed below it. They are added on the PC. */
export function GamesPage() {
  const { data: games = NONE, error, isPending, refetch } = useGames();
  const [params, setParams] = useSearchParams();
  // Links such as /games?play=ID open the start dialog of that game.
  const [chosenId, setChosenId] = useState<string | null>(params.get('play'));
  const [dialog, setDialog] = useState<'play' | 'edit' | null>(params.has('play') ? 'play' : null);
  const threeD = useRoomReady();
  useTitle('Games');
  useRoomView('games');

  const sorted = useMemo(() => [...games].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.title.localeCompare(b.title)), [games]);
  const index = Math.max(0, sorted.findIndex((game) => game.id === chosenId));
  const game = sorted[index] as Game | undefined;
  const step = (by: number) => setChosenId(sorted[(index + by + sorted.length) % sorted.length].id);

  const fronts = useCaseFronts(sorted, index, threeD);
  useShelf(fronts, index, useCallback((picked: number) => setChosenId(sorted[picked]?.id ?? null), [sorted]));

  const close = () => {
    setDialog(null);
    if (params.has('play')) setParams({}, { replace: true });
  };

  if (!game) {
    return (
      <div className={cx(GUTTER, 'flex flex-1 flex-col justify-center pb-[12vh]')}>
        {isPending && <Loading />}
        <ErrorNotice error={error} retry={() => void refetch()} />
        {!isPending && !error && <NoGames />}
      </div>
    );
  }
  return (
    <>
      <section
        aria-label="Shelf"
        className={cx(GUTTER, 'flex flex-col items-center gap-2 text-center', threeD ? 'h-[calc(100dvh-5.5rem)] min-h-[34rem] justify-end pb-9' : 'pt-4 pb-12')}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') step(1);
          if (event.key === 'ArrowLeft') step(-1);
        }}
      >
        {!threeD && (
          <div className="mb-6 w-44">
            <GameCase game={game} />
          </div>
        )}
        <div aria-live="polite">
          <h1 className="text-[clamp(1.8rem,3.2vw,2.9rem)]">{game.title}</h1>
          <p className="mt-1.5 text-[#c3cad8]">
            <About game={game} />
          </p>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
          {sorted.length > 1 && (
            <Button aria-label="Previous game" onClick={() => step(-1)}>
              Previous
            </Button>
          )}
          <Button look="primary" icon="play" disabled={!game.launchTarget} onClick={() => setDialog('play')}>
            Play
          </Button>
          {sorted.length > 1 && (
            <Button aria-label="Next game" onClick={() => step(1)}>
              Next
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Favourite game={game} />
          <Button small look="quiet" onClick={() => setDialog('edit')}>
            Quality and notes
          </Button>
        </div>
        {!game.launchTarget && <p className="text-warn">This game cannot start yet. Choose its program in the Ownstream app on your PC.</p>}
      </section>
      <AllGames games={sorted} chosen={game} onChoose={setChosenId} />
      {dialog === 'play' && game.launchTarget && <StartSessionDialog key={game.id} game={game} onClose={close} />}
      {dialog === 'edit' && <GameDialog key={game.id} game={game} onClose={close} />}
    </>
  );
}

function About({ game }: { game: Game }) {
  const { data: sessions } = useSessions();
  const last = sessions?.find((session) => session.gameId === game.id);
  const played = last ? `Played ${formatAgo(last.startedAt ?? last.createdAt)}` : 'Not played yet';
  return <>{[details(game), played].filter(Boolean).join('. ')}</>;
}

function Favourite({ game }: { game: Game }) {
  const { update } = useResource<Game, { isFavorite: boolean }>('games');
  return (
    <IconButton
      icon="star"
      label={game.isFavorite ? `Remove ${game.title} from favourites` : `Add ${game.title} to favourites`}
      aria-pressed={game.isFavorite}
      onClick={() => update.mutate({ id: game.id, isFavorite: !game.isFavorite }, { onError: toastError })}
      className={cx(game.isFavorite && 'text-warn! [&_path]:fill-current')}
    />
  );
}

function AllGames({ games, chosen, onChoose }: { games: Game[]; chosen: Game; onChoose(id: string): void }) {
  const [filter, setFilter] = useState('');
  const text = useDeferredValue(filter.trim().toLowerCase());
  const shown = games.filter((game) => !text || [game.title, ...game.genres].some((value) => value.toLowerCase().includes(text)));
  const choose = (id: string) => {
    onChoose(id);
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <section className={cx(GUTTER, 'space-y-7 pt-4 pb-16')}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-[1.5rem]">All games</h2>
        <input type="search" aria-label="Filter your games" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Title or genre" className="well min-h-11 w-full max-w-64 px-4" />
      </div>
      {shown.length === 0 && <p className="text-muted">No game matches.</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-6 gap-y-8 pl-1.5">
        {shown.map((game) => (
          <li key={game.id}>
            <button type="button" aria-current={game === chosen || undefined} onClick={() => choose(game.id)} className="case-turns w-full text-left">
              <GameCase game={game} />
              <span className="mt-3 block leading-snug font-medium">{game.title}</span>
              <span className="text-sm text-muted">{details(game)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        Games are added in the Ownstream app on your PC. Covers come from Steam, details from{' '}
        <a href="https://rawg.io" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-text">
          RAWG
        </a>
        .
      </p>
    </section>
  );
}

function NoGames() {
  const { pc } = useCurrentPc();
  return (
    <div className="mx-auto max-w-2xl space-y-5 text-center">
      <h1 className="title-huge">Your games belong here</h1>
      <p className="mx-auto max-w-[48ch] text-lg text-[#c3cad8]">
        Open Ownstream Host on your gaming PC and press Add a game. It finds the games that are installed, and you can drop any other game into the window.
      </p>
      {pc === null && (
        <div className="flex flex-wrap justify-center gap-2.5">
          <a href={HOST_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={buttonClass('primary')}>
            Download Ownstream Host
          </a>
          <Link to="/devices" className={buttonClass()}>
            Pair your PC
          </Link>
        </div>
      )}
    </div>
  );
}
