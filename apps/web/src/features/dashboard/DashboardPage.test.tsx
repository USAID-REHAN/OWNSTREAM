import { RealtimeEvent } from '@ownstream/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, renderPage } from '@/test/render';
import { DashboardPage } from './DashboardPage';

const ME = { id: 'u', email: 'a@example.com', displayName: 'Usaid', avatarUrl: null, telegramLinked: false, createdAt: '', updatedAt: '' };
const API = { 'GET /me': ME, 'GET /devices': [PC], 'GET /games': [], 'GET /sessions': [], 'GET /alert-rules': [], 'GET /stream-profiles': [] };

describe('DashboardPage', () => {
  it('shows live readings and switches the mode', async () => {
    const user = userEvent.setup();
    fakeApi(API);
    const { pc } = renderPage(<DashboardPage />);
    await screen.findByText('Online');

    act(() => pc.push(RealtimeEvent.HostHeartbeat, { hostId: pc.hostId, cpu: 23.4, gpu: null, ram: 51, mode: 'ai' }));
    expect(screen.getByRole('meter', { name: 'Processor' })).toHaveAttribute('aria-valuenow', '23');
    expect(screen.getByRole('meter', { name: 'Graphics card' })).toHaveAttribute('aria-valuetext', 'No reading');

    await user.click(screen.getByRole('radio', { name: 'Streaming' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Streaming' })).toBeChecked());
    expect(pc.sent).toContainEqual({ event: RealtimeEvent.ModeSet, payload: { hostId: pc.hostId, mode: 'streaming' } });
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
    await user.click(screen.getByRole('button', { name: 'End session and switch' }));
    await waitFor(() => expect(pc.mode).toBe('ai'));
  });

  it('explains the first steps when no PC is paired', async () => {
    fakeApi({ ...API, 'GET /devices': [] });
    renderPage(<DashboardPage />);
    expect(await screen.findByText('Connect your PC in three steps')).toBeInTheDocument();
  });
});
