import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderPage } from '@/test/render';
import { RulesPage } from './RulesPage';

const ME = { id: 'u', email: null, displayName: 'Bilal', avatarUrl: null, telegramLinked: false, createdAt: '', updatedAt: '' };
const API = { 'GET /me': ME, 'GET /alert-rules': [{ id: 'a1', event: 'host_offline', enabled: true }], 'GET /access-rules': [] };

describe('RulesPage', () => {
  it('turns alerts on and off', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ ...API, 'PATCH /alert-rules/a1': {}, 'POST /alert-rules': {} });
    renderPage(<RulesPage />);

    const offline = await screen.findByRole('switch', { name: 'PC goes offline' });
    expect(offline).toBeChecked();
    await user.click(offline);
    await waitFor(() => expect(calls).toContainEqual({ route: 'PATCH /alert-rules/a1', body: { enabled: false } }));

    const finished = screen.getByRole('switch', { name: 'An agent task finishes' });
    await waitFor(() => expect(finished).toBeEnabled());
    await user.click(finished);
    await waitFor(() => expect(calls).toContainEqual({ route: 'POST /alert-rules', body: { event: 'ai_task_finished', enabled: true } }));
  });

  it('asks for the details of a rule before it is turned on', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ ...API, 'POST /access-rules': {} });
    renderPage(<RulesPage />);

    await user.click(await screen.findByRole('switch', { name: 'End a session when nobody is using it' }));
    const minutes = screen.getByLabelText('Minutes without input');
    await user.clear(minutes);
    await user.type(minutes, '15');
    await user.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(calls).toContainEqual({ route: 'POST /access-rules', body: { ruleType: 'idle_timeout', settings: { minutes: 15 }, enabled: true } }));
  });

  it('shows the code for the Telegram bot', async () => {
    const user = userEvent.setup();
    fakeApi({ ...API, 'POST /telegram/link-code': { code: '482913', expiresAt: '2026-12-12T10:10:00Z', link: 'https://t.me/OwnstreamBot?start=482913' } });
    renderPage(<RulesPage />);
    await user.click(await screen.findByRole('button', { name: 'Link Telegram' }));
    expect(await screen.findByText('/start 482913')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the bot in Telegram' })).toHaveAttribute('href', 'https://t.me/OwnstreamBot?start=482913');
  });
});
