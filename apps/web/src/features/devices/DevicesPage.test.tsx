import { RealtimeEvent } from '@ownstream/shared';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, PC, refuse, renderPage } from '@/test/render';
import { DevicesPage } from './DevicesPage';

describe('DevicesPage', () => {
  it('pairs a PC with the code it shows and says when it is online', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [], 'POST /devices/pair': { status: 'claimed', hostName: 'Desk PC' } });
    const { pc } = renderPage(<DevicesPage />);
    const button = await screen.findByRole('button', { name: 'Pair PC' });
    expect(button).toBeDisabled();

    await user.type(screen.getByLabelText('Code from the PC'), '12 34-56');
    await user.click(button);

    expect(calls.find((c) => c.route === 'POST /devices/pair')?.body).toEqual({ code: '123456' });
    expect(await screen.findByText(/Waiting for Desk PC to connect/)).toBeInTheDocument();
    act(() => pc.push(RealtimeEvent.HostOnline, { hostId: pc.hostId, mode: 'ai' }));
    expect(await screen.findByText('Desk PC is paired and online')).toBeInTheDocument();
  });

  it('shows why a code was refused', async () => {
    const user = userEvent.setup();
    fakeApi({ 'GET /devices': [], 'POST /devices/pair': () => refuse(404, 'Pairing code not found or expired') });
    renderPage(<DevicesPage />);
    await user.type(await screen.findByLabelText('Code from the PC'), '000000');
    await user.click(screen.getByRole('button', { name: 'Pair PC' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pairing code not found or expired');
  });

  it('asks before it unpairs a PC', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ 'GET /devices': [PC], [`DELETE /devices/${PC.id}`]: undefined });
    renderPage(<DevicesPage />);
    await user.click(await screen.findByRole('button', { name: `Unpair ${PC.name}` }));
    expect(calls.some((c) => c.route.startsWith('DELETE'))).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Unpair' }));
    expect(await screen.findByText(`${PC.name} was unpaired`)).toBeInTheDocument();
  });
});
