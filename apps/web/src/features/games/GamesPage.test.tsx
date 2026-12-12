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
const API = { 'GET /devices': [PC], 'GET /stream-profiles': [] };

describe('GamesPage', () => {
  it('switches the PC to streaming mode, starts the game and opens the player', async () => {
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

  it('checks how a game starts before it is saved', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ ...API, 'GET /games': [game({ launchTarget: null })], 'PATCH /games/g1': game({}) });
    renderPage(<GamesPage />, { path: '/games' });

    await user.click(await screen.findByRole('button', { name: 'Set up' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Steam link'), 'mafia');
    await user.click(dialog.getByRole('button', { name: 'Save game' }));
    expect(dialog.getByText(/needs steam:\/\/rungameid/)).toBeInTheDocument();

    await user.clear(dialog.getByLabelText('Steam link'));
    await user.type(dialog.getByLabelText('Steam link'), 'steam://rungameid/50130');
    await user.click(dialog.getByRole('button', { name: 'Save game' }));
    await waitFor(() => expect(calls.find((c) => c.route === 'PATCH /games/g1')?.body).toMatchObject({ launch: 'steam', launchTarget: 'steam://rungameid/50130' }));
  });

  it('adds a game by hand when the search is not available', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ ...API, 'GET /games': [], 'GET /games/search': () => refuse(503, 'Game search is not set up on this server; add the game by hand'), 'POST /games': game({ title: 'My game', launchTarget: null }) });
    renderPage(<GamesPage />, { path: '/games' });

    await user.click((await screen.findAllByRole('button', { name: 'Add a game' }))[0]);
    await user.type(screen.getByLabelText('Title'), 'My game');
    expect(await screen.findByText(/add the game by hand/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add "My game" without details' }));
    expect(await screen.findByText('How does My game start?')).toBeInTheDocument();
    expect(calls.find((c) => c.route === 'POST /games')?.body).toEqual({ title: 'My game' });
  });
});
