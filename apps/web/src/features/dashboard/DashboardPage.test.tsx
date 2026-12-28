import { RealtimeEvent } from '@ownstream/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, renderPage } from '@/test/render';
import { DashboardPage } from './DashboardPage';

const ME = { id: 'u', email: 'a@example.com', displayName: 'Usaid', avatarUrl: null, telegramLinked: false, createdAt: '', updatedAt: '' };
const API = { 'GET /me': ME, 'GET /devices': [PC], 'GET /games': [], 'GET /sessions': [], 'GET /alert-rules': [], 'GET /agent-tasks': [], 'GET /personas': [], 'GET /stream-profiles': [] };

describe('DashboardPage', () => {
  it('shows live readings and switches the mode', async () => {
    const user = userEvent.setup();
    fakeApi(API);
    const { pc } = renderPage(<DashboardPage />);
    await screen.findByText('Online');

    act(() => pc.push(RealtimeEvent.HostHeartbeat, { hostId: pc.hostId, cpu: 23.4, gpu: null, ram: 51, mode: 'ai' }));
    expect(screen.getByRole('meter', { name: 'Processor' })).toHaveAttribute('aria-valuenow', '23');
    expect(screen.getByRole('meter', { name: 'Graphics card' })).toHaveAttribute('aria-valuetext', 'No reading');

    await user.click(screen.getByRole('radio', { name: 'Play' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Play' })).toBeChecked());
    expect(pc.sent).toContainEqual({ event: RealtimeEvent.ModeSet, payload: { hostId: pc.hostId, mode: 'streaming' } });
  });

  it('warns when the PC stays under heavy load, and stops when it has room again', async () => {
    fakeApi(API);
    const { pc } = renderPage(<DashboardPage />);
    await screen.findByText('Online');
    const beat = (ram: number) => act(() => pc.push(RealtimeEvent.HostHeartbeat, { hostId: pc.hostId, cpu: 20, gpu: null, ram, mode: 'ai' }));
    beat(96);
    beat(96);
    expect(screen.queryByText(/under heavy load/)).not.toBeInTheDocument();
    beat(96);
    expect(screen.getByText(/under heavy load: its memory is almost full/)).toBeInTheDocument();
    beat(60);
    expect(screen.queryByText(/under heavy load/)).not.toBeInTheDocument();
  });

  it('asks before a mode change that would end an open session', async () => {
    const user = userEvent.setup();
    const pc = new FakePc();
    pc.mode = 'streaming';
    const session = { id: 's', hostDeviceId: PC.id, gameTitle: 'Mafia II', status: 'active', startedAt: '2026-12-12T09:00:00Z', createdAt: '2026-12-12T09:00:00Z', lengthSeconds: null };
    fakeApi({ ...API, 'GET /sessions': [session] });
    renderPage(<DashboardPage />, { pc });

    await screen.findByText('Online');
    await user.click(await screen.findByRole('radio', { name: 'AI' }));
    expect(pc.mode).toBe('streaming');
    expect(screen.getByRole('dialog')).toHaveTextContent(/closes the game\. Save your progress first/);
    await user.click(screen.getByRole('button', { name: 'End session and switch' }));
    await waitFor(() => expect(pc.mode).toBe('ai'));
  });

  it('opens a new chat with the answer to a question that was asked here', async () => {
    const user = userEvent.setup();
    const pc = new FakePc();
    const asked: unknown[] = [];
    pc.onRequest = async (request) => {
      if (request.type !== 'ask') return;
      asked.push(request);
      await pc.reply(RealtimeEvent.ChatDone, { type: 'reply', requestId: request.requestId, chunks: 0, message: { id: 'r', at: '2026-12-12T09:00:00Z', model: request.model }, stopped: false, tokensPerSecond: null });
    };
    const chat = { id: '33333333-3333-4333-8333-333333333333', hostDeviceId: PC.id, personaId: null, title: 'Chat', model: 'qwen2.5:3b', createdAt: '', updatedAt: '' };
    const calls = fakeApi({ ...API, 'POST /conversations': chat });
    const { router } = renderPage(<DashboardPage />, { pc });

    await user.type(await screen.findByLabelText('Your question'), 'What is a private key?{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/chat/${chat.id}`));
    await waitFor(() => expect(asked).toMatchObject([{ text: 'What is a private key?', model: 'qwen2.5:3b', persona: null }]));
    // The server learns that there is a chat, but not what was asked.
    expect(JSON.stringify(calls)).not.toContain('private key');
  });

  it('offers the game that was played last in Play mode', async () => {
    const pc = new FakePc();
    pc.mode = 'streaming';
    const game = (id: string, title: string) => ({ id, title, genres: [], coverUrl: null, launchTarget: 'steam://rungameid/1', isFavorite: id === 'g1' });
    const session = { id: 's', gameId: 'g2', gameTitle: 'Days Gone', status: 'ended', startedAt: '2026-12-12T09:00:00Z', createdAt: '2026-12-12T09:00:00Z', lengthSeconds: 2400 };
    fakeApi({ ...API, 'GET /games': [game('g1', 'Mafia II'), game('g2', 'Days Gone')], 'GET /sessions': [session] });
    renderPage(<DashboardPage />, { pc });
    expect(await screen.findByRole('heading', { level: 1, name: 'Days Gone' })).toBeInTheDocument();
    expect(screen.getByText(/Played for 40 min/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
  });

  it('explains the first steps when no PC is paired', async () => {
    fakeApi({ ...API, 'GET /devices': [] });
    renderPage(<DashboardPage />);
    expect(await screen.findByText('Connect your PC in three steps')).toBeInTheDocument();
  });
});
