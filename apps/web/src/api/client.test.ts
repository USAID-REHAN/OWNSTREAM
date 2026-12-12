import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readEnv } from '@/lib/env';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }));
const { api, ApiError, serverWaking } = await import('./client');

const session = (token: string) => ({ data: { session: { access_token: token } } });
const fetchMock = vi.fn<typeof fetch>();
const sentToken = (call: number) => (fetchMock.mock.calls[call][1]?.headers as Record<string, string>).Authorization;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  auth.getSession.mockResolvedValue(session('old'));
});

describe('api', () => {
  it('sends the login token and returns the answer', async () => {
    fetchMock.mockResolvedValue(Response.json([{ id: '1' }]));
    expect(await api('/games')).toEqual([{ id: '1' }]);
    expect(sentToken(0)).toBe('Bearer old');
  });

  it('refreshes an expired login once and repeats the call', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 })).mockResolvedValueOnce(Response.json({ ok: true }));
    auth.refreshSession.mockResolvedValue(session('new'));

    expect(await api('/me')).toEqual({ ok: true });
    expect(sentToken(1)).toBe('Bearer new');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('signs out when the server still refuses the login', async () => {
    fetchMock.mockImplementation(async () => Response.json({ message: 'Invalid or expired token' }, { status: 401 }));
    auth.refreshSession.mockResolvedValue({ data: { session: null } });

    await expect(api('/me')).rejects.toMatchObject({ status: 401 });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('turns every kind of failure into a sentence', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: ['name is too long', 'code must be six digits'] }, { status: 400 }));
    await expect(api('/x')).rejects.toThrow('name is too long. code must be six digits');

    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    await expect(api('/x')).rejects.toThrow('The server had a problem');

    fetchMock.mockResolvedValueOnce(Response.json({ message: 'ThrottlerException: Too Many Requests' }, { status: 429 }));
    await expect(api('/x')).rejects.toThrow('Wait a minute');

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api('/x')).rejects.toEqual(new ApiError('The Ownstream server could not be reached. Check your internet connection and try again.', 0));
  });

  it('reports a server that is waking up, and stops when it answers', async () => {
    vi.useFakeTimers();
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const call = api('/health');

    await vi.advanceTimersByTimeAsync(3_000);
    expect(serverWaking.get()).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(serverWaking.get()).toBe(true);
    answer(Response.json({}));
    await call;
    expect(serverWaking.get()).toBe(false);
    vi.useRealTimers();
  });
});

describe('readEnv', () => {
  it('prefers the settings of the running container over the built-in ones', () => {
    const built = { VITE_API_URL: 'http://localhost:3000', VITE_SUPABASE_URL: 'https://dev.supabase.co', VITE_SUPABASE_ANON_KEY: 'dev' };
    expect(readEnv({ VITE_API_URL: 'https://api.example.com/', VITE_SUPABASE_URL: '' }, built)).toEqual({
      VITE_API_URL: 'https://api.example.com',
      VITE_SUPABASE_URL: 'https://dev.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'dev',
    });
  });
});
