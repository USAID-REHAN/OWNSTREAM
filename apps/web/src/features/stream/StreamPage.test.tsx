import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, PC, renderPage } from '@/test/render';
import { StreamPage } from './StreamPage';

const SESSION = {
  id: 's1',
  hostDeviceId: PC.id,
  gameTitle: 'Days Gone',
  status: 'ended',
  startedAt: '2026-12-12T09:00:00Z',
  createdAt: '2026-12-12T09:00:00Z',
  lengthSeconds: 5400,
  avgFps: 58.5,
  avgLatencyMs: 24,
  note: null,
};

describe('StreamPage', () => {
  it('lists past sessions and saves a note', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [PC], 'GET /sessions': [SESSION], 'GET /stream-profiles': [], 'PATCH /sessions/s1': SESSION });
    renderPage(<StreamPage />);

    const row = (await screen.findByText('Days Gone')).closest('tr')!;
    expect(row).toHaveTextContent('1 h 30 min');
    expect(row).toHaveTextContent('58.5');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await user.type(screen.getByLabelText('Note'), 'Smooth');
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(calls).toContainEqual({ route: 'PATCH /sessions/s1', body: { note: 'Smooth' } }));
  });

  it('creates a quality profile', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [PC], 'GET /sessions': [], 'GET /stream-profiles': [], 'POST /stream-profiles': {} });
    renderPage(<StreamPage />);
    await user.click(await screen.findByRole('button', { name: 'New profile' }));
    await user.type(screen.getByLabelText('Name'), 'Hotel');
    await user.selectOptions(screen.getByLabelText('Resolution'), '1280x720');
    await user.selectOptions(screen.getByLabelText('Frames per second'), '30');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ route: 'POST /stream-profiles', body: { name: 'Hotel', width: 1280, height: 720, frameRate: 30, bitrateKbps: 12_000, engine: 'builtin' } }),
    );
  });
});
