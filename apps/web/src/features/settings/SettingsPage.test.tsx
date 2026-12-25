import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeEvent } from '@ownstream/shared';
import { DEFAULT_PREFERENCES, parsePreferences, preferences, setPreferences } from '@/lib/preferences';
import { FakePc } from '@/test/fake-pc';
import { fakeApi, PC, renderPage } from '@/test/render';

const auth = vi.hoisted(() => ({ signOut: vi.fn(async () => ({ error: null })), getSession: async () => ({ data: { session: null } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }));
const { SettingsPage } = await import('./SettingsPage');

const ME = { id: 'u', email: 'a@example.com', displayName: 'Usaid', avatarUrl: null, telegramLinked: false, createdAt: '', updatedAt: '' };
const PERSONA = { id: 'p1', name: 'Exam coach', systemPrompt: 'Explain.', creativity: 0.5 };
const PROFILE = { id: 'q1', name: 'Hotel Wi-Fi', width: 1280, height: 720, frameRate: 60, bitrateKbps: 6000, engine: 'builtin' };
const API = { 'GET /me': ME, 'GET /devices': [PC], 'GET /personas': [PERSONA], 'GET /stream-profiles': [PROFILE] };

beforeEach(() => {
  localStorage.clear();
  preferences.set(DEFAULT_PREFERENCES);
});

describe('SettingsPage', () => {
  it('saves the colours, the defaults for chats and the defaults for playing in this browser', async () => {
    const user = userEvent.setup();
    const pc = new FakePc();
    pc.onRequest = async ({ requestId }) => pc.reply(RealtimeEvent.ChatDone, { type: 'models', requestId, chunks: 0, models: ['qwen2.5:3b', 'llama3.2:1b'] });
    fakeApi(API);
    renderPage(<SettingsPage />, { pc });

    await user.click(screen.getByRole('radio', { name: 'Violet and rose' }));
    await user.selectOptions(screen.getByLabelText('3D picture'), 'off');
    await user.click(screen.getByRole('link', { name: 'Chat' }));
    await screen.findByRole('option', { name: 'llama3.2:1b' });
    await user.selectOptions(screen.getByLabelText('Model'), 'llama3.2:1b');
    await screen.findByRole('option', { name: 'Exam coach' });
    await user.selectOptions(screen.getByLabelText('Persona'), 'p1');
    await user.click(screen.getByRole('switch', { name: 'Enter sends the question' }));
    await user.click(screen.getByRole('link', { name: 'Playing' }));
    await screen.findByRole('option', { name: /Hotel Wi-Fi/ });
    await user.selectOptions(screen.getByLabelText('Stream quality'), 'q1');
    await user.click(screen.getByRole('switch', { name: 'Start with sound' }));

    const saved = parsePreferences(localStorage.getItem('ownstream.settings'));
    expect(saved).toMatchObject({ theme: 'violet', effects: 'off', chatModel: 'llama3.2:1b', chatPersonaId: 'p1', enterSends: false, streamProfileId: 'q1', streamSound: false, notifyAgent: false });
  });

  it('turns notifications on only when the browser allows them', async () => {
    const user = userEvent.setup();
    const ask = vi.fn(async () => 'denied');
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { requestPermission: ask }));
    fakeApi(API);
    renderPage(<SettingsPage />);
    await user.click(screen.getByRole('link', { name: 'Notifications' }));
    const box = screen.getByRole('switch', { name: 'Tell me in this browser' });
    await user.click(box);
    expect(await screen.findByText(/does not allow notifications/)).toBeInTheDocument();
    expect(box).not.toBeChecked();
    ask.mockResolvedValue('granted');
    await user.click(box);
    await waitFor(() => expect(box).toBeChecked());
    vi.unstubAllGlobals();
  });

  it('signs out here or everywhere', async () => {
    const user = userEvent.setup();
    fakeApi(API);
    renderPage(<SettingsPage />);
    await user.click(screen.getByRole('link', { name: 'Account' }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' });
    await user.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'global' });
  });

  it('asks for a word before the account is deleted', async () => {
    const user = userEvent.setup();
    const calls = fakeApi({ ...API, 'DELETE /me': undefined });
    renderPage(<SettingsPage />);
    await user.click(screen.getByRole('link', { name: 'Account' }));
    await user.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Delete everything' })).toBeDisabled();
    await user.type(dialog.getByRole('textbox'), 'DELETE');
    await user.click(dialog.getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(calls.some((c) => c.route === 'DELETE /me')).toBe(true));
  });

  it('opens Profile from the account link and keeps edits when switching sections', async () => {
    const user = userEvent.setup();
    fakeApi(API);
    renderPage(<SettingsPage />, { path: '/settings', at: '/settings#account' });

    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'New name');
    await user.click(screen.getByRole('link', { name: 'Password' }));
    expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Profile' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('New name');
  });
});

describe('the saved settings', () => {
  it('survive damaged or unknown values', () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{broken')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('[]')).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"theme":"toString","effects":7,"enterSends":"no","chatModel":""}')).toEqual(DEFAULT_PREFERENCES);
  });

  it('count in other tabs at once', () => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'ownstream.settings', newValue: '{"theme":"emerald"}' }));
    expect(preferences.get().theme).toBe('emerald');
    setPreferences({ theme: 'ice' });
  });
});
