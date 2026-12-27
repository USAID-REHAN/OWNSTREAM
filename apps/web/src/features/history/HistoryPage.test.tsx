import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderPage } from '@/test/render';
import { HistoryPage } from './HistoryPage';
import { meaningOf } from './text';

const entry = (id: number, action: string, ip: string | null = null) => ({ id: String(id), action, entity: null, ip, createdAt: '2026-12-27T10:00:00Z' });

describe('HistoryPage', () => {
  it('lists what happened in words, marks what was refused, and filters', async () => {
    const user = userEvent.setup();
    fakeApi({ 'GET /audit-log': [entry(3, 'agent.refused_path'), entry(2, 'device.paired', '203.0.113.5'), entry(1, 'something.new_here')] });
    renderPage(<HistoryPage />);
    const list = await screen.findByRole('list', { name: 'Account history' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('The PC stopped the agent from leaving its folder');
    expect(items[0]).toHaveTextContent('Refused');
    expect(items[1]).toHaveTextContent('From 203.0.113.5');
    expect(items[2]).toHaveTextContent('Something new here');
    expect(screen.queryByRole('button', { name: 'Show older entries' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Show'), 'pc');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });

  it('loads older entries', async () => {
    const user = userEvent.setup();
    let page = 0;
    fakeApi({ 'GET /audit-log': () => (page++ ? [entry(1, 'device.unpaired')] : Array.from({ length: 50 }, (_, i) => entry(100 - i, 'session.ended'))) });
    renderPage(<HistoryPage />);
    await user.click(await screen.findByRole('button', { name: 'Show older entries' }));
    expect(await screen.findByText('A PC was unpaired')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(51);
  });

  it('has words for everything the server refuses on the realtime connection', () => {
    expect(meaningOf('realtime.denied:rtc:offer')).toMatchObject({ tone: 'bad' });
  });
});
