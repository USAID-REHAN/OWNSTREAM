import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useGames, useResource } from '@/api/hooks';
import type { Game } from '@/api/types';
import { cx } from '@/lib/format';
import { StartSessionDialog } from '@/sessions/StartSessionDialog';
import { Button, IconButton } from '@/ui/controls';
import { ConfirmDialog, Empty, ErrorNotice, Loading, toast, toastError } from '@/ui/feedback';
import { Icon } from '@/ui/Icon';
import { Page } from '@/ui/layout';
import { AddGameDialog } from './AddGameDialog';
import { Cover } from './Cover';
import { GameDialog } from './GameDialog';

type Open = { kind: 'add' } | { kind: 'edit' | 'play' | 'remove'; game: Game };

export function GamesPage() {
  const { data: games, error, isPending, refetch } = useGames();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Open | null>(null);
  const [filter, setFilter] = useState('');
  const [onlyFavourites, setOnlyFavourites] = useState(false);

  // Links such as /games?play=ID open the start dialog of that game.
  const linked = games?.find((game) => game.id === params.get('play'));
  const open: Open | null = dialog ?? (linked ? { kind: 'play', game: linked } : null);
  const close = () => {
    setDialog(null);
    setParams({}, { replace: true });
  };

  const text = filter.trim().toLowerCase();
  const shown = games
    ?.filter((game) => !onlyFavourites || game.isFavorite)
    .filter((game) => !text || [game.title, ...game.genres].some((value) => value.toLowerCase().includes(text)))
    .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.title.localeCompare(b.title));

  return (
    <Page
      title="Game library"
      about="The games on your PC. Press Play to start one from here."
      action={
        <Button look="primary" icon="plus" onClick={() => setDialog({ kind: 'add' })}>
          Add a game
        </Button>
      }
    >
      <ErrorNotice error={error} retry={() => void refetch()} />
      {isPending && <Loading rows={4} />}
      {games?.length === 0 && (
        <Empty title="Your library is empty">Search for a game to get its cover and details, or type everything yourself.</Empty>
      )}
      {games && games.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-56 flex-1 sm:max-w-sm">
              <span className="sr-only">Filter your games</span>
              <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter by title or genre"
                className="w-full rounded-lg border border-line bg-field py-2 pr-3 pl-10 placeholder:text-muted/80 focus:border-teal focus:outline-none"
              />
            </label>
            <Button icon="star" aria-pressed={onlyFavourites} onClick={() => setOnlyFavourites(!onlyFavourites)} className={cx(onlyFavourites && 'border-teal! text-teal!')}>
              Favourites
            </Button>
          </div>
          {shown?.length === 0 && <p className="text-muted">No game matches.</p>}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-5">
            {shown?.map((game) => (
              <GameCard key={game.id} game={game} onOpen={setDialog} />
            ))}
          </ul>
        </>
      )}
      {games?.some((game) => game.rawgId) && (
        <p className="text-sm text-muted">
          Game details and covers come from{' '}
          <a href="https://rawg.io" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-text">
            RAWG
          </a>
          .
        </p>
      )}

      {open?.kind === 'add' && <AddGameDialog onClose={close} onAdded={(game) => setDialog({ kind: 'edit', game })} />}
      {open?.kind === 'edit' && <GameDialog key={open.game.id} game={open.game} onClose={close} />}
      {open?.kind === 'play' && <StartSessionDialog game={open.game} onClose={close} />}
      {open?.kind === 'remove' && <RemoveDialog game={open.game} onClose={close} />}
    </Page>
  );
}

function GameCard({ game, onOpen }: { game: Game; onOpen(open: Open): void }) {
  const { update } = useResource<Game, { isFavorite: boolean }>('games');
  const details = [game.released?.slice(0, 4), ...game.genres.slice(0, 2)].filter(Boolean).join(', ');
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <Cover url={game.coverUrl} title={game.title} />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg leading-snug">{game.title}</h2>
          <IconButton
            icon="star"
            label={game.isFavorite ? `Remove ${game.title} from favourites` : `Add ${game.title} to favourites`}
            aria-pressed={game.isFavorite}
            onClick={() => update.mutate({ id: game.id, isFavorite: !game.isFavorite }, { onError: toastError })}
            className={cx('-mt-1 -mr-2', game.isFavorite && 'text-warn! [&_path]:fill-current')}
          />
        </div>
        <p className="mb-4 text-sm text-muted">{details || 'Added by hand'}</p>
        <div className="mt-auto flex items-center gap-1">
          <Button small look="primary" icon={game.launchTarget ? 'play' : undefined} onClick={() => onOpen({ kind: game.launchTarget ? 'play' : 'edit', game })}>
            {game.launchTarget ? 'Play' : 'Set up'}
          </Button>
          <Button small look="quiet" aria-label={`Edit ${game.title}`} onClick={() => onOpen({ kind: 'edit', game })}>
            Edit
          </Button>
          <Button small look="quiet" aria-label={`Remove ${game.title}`} onClick={() => onOpen({ kind: 'remove', game })}>
            Remove
          </Button>
        </div>
      </div>
    </li>
  );
}

function RemoveDialog({ game, onClose }: { game: Game; onClose(): void }) {
  const { remove } = useResource<Game, object>('games', 'sessions');
  const onSuccess = () => {
    toast(`${game.title} was removed`);
    onClose();
  };
  return (
    <ConfirmDialog title={`Remove ${game.title}?`} confirm="Remove" busy={remove.isPending} error={remove.error} onClose={onClose} onConfirm={() => remove.mutate(game.id, { onSuccess })}>
      It is only removed from this library. The game stays installed on your PC.
    </ConfirmDialog>
  );
}
