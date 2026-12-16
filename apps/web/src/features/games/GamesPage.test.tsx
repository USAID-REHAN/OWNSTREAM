import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, refuse, renderPage } from '@/test/render';
import { GamesPage } from './GamesPage';

const game = (change: object) => ({
  id: 'g1',
  title: 'Mafia II',
  rawgId: null,
  coverUrl: null,
  description: null,
  genres: ['Action'],
  released: '2010-08-23',
  launch: 'steam',
  launchTarget: 'steam://rungameid/50130',
  hostDeviceId: null,
  profileId: null,
  isFavorite: false,
  notes: null,
  createdAt: '',
  updatedAt: '',
  ...change,
});
const API = { 'GET /devices': [PC], 'GET /stream-profiles': [], 'GET /sessions': [] };

describe('GamesPage', () => {
  it('switches the PC to Play mode, starts the game and opens the player', async () => {
    const user = userEvent.setup();
    const pc = new FakePc();
    const calls = fakeApi({ ...API, 'GET /games': [game({})], 'POST /sessions': { id: 's1', status: 'requested' } });
    const { router } = renderPage(<GamesPage />, { path: '/games', pc });

    await user.click(await screen.findByRole('button', { name: 'Play' }));
    await user.click(await screen.findByRole('button', { name: 'Switch and start' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/stream/s1'));
    expect(pc.mode).toBe('streaming');
    expect(calls.find((c) => c.route === 'POST /sessions')?.body).toEqual({ hostDeviceId: PC.id, gameId: 'g1' });
  });

  it('shows the rule that refused a session', async () => {
    const user = userEvent.setup();
    fakeApi({ ...API, 'GET /games': [game({})], 'POST /sessions': () => refuse(403, 'Sessions are only allowed from 08:00 to 23:00') });
    renderPage(<GamesPage />, { path: '/games' });
    await user.click(await screen.findByRole('button', { name: 'Play' }));
    await user.click(await screen.findByRole('button', { name: 'Switch and start' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('only allowed from 08:00 to 23:00');
  });

  it('moves along the shelf, and starts the game that stands in front', async () => {
    const user = userEvent.setup();
    fakeApi({ ...API, 'GET /games': [game({}), game({ id: 'g2', title: 'Days Gone', genres: ['Adventure'], launchTarget: null })] });
    renderPage(<GamesPage />, { path: '/games' });

    // Sorted by name, and this one was added without a program.
    expect(await screen.findByRole('heading', { level: 1, name: 'Days Gone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next game' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Mafia II' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();

    await user.type(screen.getByRole('searchbox', { name: 'Filter your games' }), 'advent');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Mafia II/ })).not.toBeInTheDocument());
    window.scrollTo = () => undefined;
    window.matchMedia = () => ({ matches: true }) as MediaQueryList;
    await user.click(screen.getByRole('button', { name: /^Days Gone/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Days Gone' })).toBeInTheDocument();
  });

  it('writes the name on a picture that does not show it', async () => {
    const cover = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/50130/library_600x900_2x.jpg';
    fakeApi({ ...API, 'GET /games': [game({ coverUrl: cover }), game({ id: 'g2', title: 'Minecraft', coverUrl: 'https://media.rawg.io/media/games/b4e/b4e.jpg' })] });
    const { container } = renderPage(<GamesPage />, { path: '/games' });
    await screen.findByRole('heading', { level: 1 });
    const list = within(screen.getByRole('list'));
    const [mafia, minecraft] = list.getAllByRole('button');
    expect(mafia.querySelector('img')).toHaveAttribute('src', cover);
    expect(mafia.querySelector('.case-name')).toBeNull();
    expect(minecraft.querySelector('img')).toHaveAttribute('src', 'https://media.rawg.io/media/resize/640/-/games/b4e/b4e.jpg');
    expect(minecraft.querySelector('.case-name')).toHaveTextContent('Minecraft');
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('has no way to add or remove a game, and says where that is done', async () => {
    fakeApi({ ...API, 'GET /games': [] });
    renderPage(<GamesPage />, { path: '/games' });
    expect(await screen.findByText(/Open Ownstream Host on your gaming PC and press Add a game/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add|remove/i })).not.toBeInTheDocument();
  });
});
