import { env } from '@/lib/env';
import { Store } from '@/lib/store';
import { supabase } from '@/lib/supabase';

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The free Render server sleeps when nobody uses it and needs up to a minute to start again. */
const SLOW_AFTER_MS = 4_000;
let slowRequests = 0;
export const serverWaking = new Store(false);

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
}

/** Calls the Ownstream server with the signed-in user's token. Throws ApiError with a message that can be shown. */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  let response = await send(path, options, data.session?.access_token);

  if (response.status === 401 && data.session) {
    // The token may have just expired. Refresh once; if that fails too, the login is really over.
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.data.session) response = await send(path, options, refreshed.data.session.access_token);
    if (response.status === 401) await supabase.auth.signOut({ scope: 'local' });
  }

  if (!response.ok) throw new ApiError(await errorMessage(response), response.status);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

async function send(path: string, { method = 'GET', body }: Options, token: string | undefined): Promise<Response> {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    serverWaking.set(++slowRequests > 0);
  }, SLOW_AFTER_MS);
  try {
    return await fetch(`${env.VITE_API_URL}/api${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('The Ownstream server could not be reached. Check your internet connection and try again.', 0);
  } finally {
    clearTimeout(timer);
    if (slow) serverWaking.set(--slowRequests > 0);
  }
}

async function errorMessage(response: Response): Promise<string> {
  if (response.status === 429) return 'Too many requests. Wait a minute and try again.';
  try {
    const { message } = (await response.json()) as { message?: string | string[] };
    const text = Array.isArray(message) ? message.join('. ') : message;
    if (text) return text;
  } catch {
    // Not JSON, for example an error page from the hosting provider.
  }
  return response.status >= 500 ? 'The server had a problem. Please try again in a moment.' : 'The request was refused.';
}
