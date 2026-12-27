import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { reload } from './hooks';

describe('loading a list again', () => {
  it('does not settle for a first load that began before the change', async () => {
    const answers: ((games: string[]) => void)[] = [];
    const queryFn = vi.fn(() => new Promise<string[]>((resolve) => answers.push(resolve)));
    const queryClient = new QueryClient();
    const games = new QueryObserver(queryClient, { queryKey: ['games'], queryFn });
    const stop = games.subscribe(() => undefined);
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    const reloaded = reload(queryClient, ['games', 'sessions']);
    answers[0]([]);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1](['Mafia II']);
    await reloaded;
    expect(games.getCurrentResult().data).toEqual(['Mafia II']);
    stop();
  });
});
