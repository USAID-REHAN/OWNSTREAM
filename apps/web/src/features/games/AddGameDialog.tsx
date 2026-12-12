import { useEffect, useState } from 'react';
import { useGameSearch, useResource } from '@/api/hooks';
import type { Game } from '@/api/types';
import { Button, TextField } from '@/ui/controls';
import { Dialog, ErrorNotice, Loading } from '@/ui/feedback';
import { Cover } from './Cover';

const TYPING_PAUSE_MS = 400;

/** The text once the user stops typing, so one search does not use up many RAWG requests. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export function AddGameDialog({ onAdded, onClose }: { onAdded(game: Game): void; onClose(): void }) {
  const [text, setText] = useState('');
  const title = text.trim();
  const search = useGameSearch(useSettled(title));
  const { create } = useResource<Game, { rawgId?: number; title?: string }>('games');
  const add = (body: { rawgId?: number; title?: string }) => create.mutate(body, { onSuccess: onAdded });

  return (
    <Dialog title="Add a game" onClose={onClose} wide>
      <div className="space-y-4">
        <TextField label="Title" type="search" autoFocus value={text} maxLength={100} onChange={(event) => setText(event.target.value)} placeholder="Mafia II" />
        <ErrorNotice error={create.error} />
        {search.isError && <ErrorNotice error={search.error} retry={() => void search.refetch()} />}
        {search.isFetching && <Loading rows={3} label="Searching" />}
        {!search.isFetching && search.data?.length === 0 && <p className="text-muted">No game found with this name.</p>}
        {!search.isFetching && search.data && search.data.length > 0 && (
          <>
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {search.data.map((result) => (
                <li key={result.rawgId} className="flex items-center gap-3 rounded-lg border border-line p-2">
                  <div className="w-24 shrink-0 overflow-hidden rounded-md">
                    <Cover url={result.coverUrl} title={result.title} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{result.title}</div>
                    <div className="text-sm text-muted">{result.released?.slice(0, 4) ?? 'Release date unknown'}</div>
                  </div>
                  <Button
                    small
                    aria-label={`Add ${result.title}`}
                    busy={create.isPending && create.variables.rawgId === result.rawgId}
                    disabled={create.isPending}
                    onClick={() => add({ rawgId: result.rawgId })}
                  >
                    Add
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">
              Search results from{' '}
              <a href="https://rawg.io" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-text">
                RAWG
              </a>
            </p>
          </>
        )}
        {title && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-muted">Not in the list?</p>
            <Button disabled={create.isPending} onClick={() => add({ title })}>
              Add "{title}" without details
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
