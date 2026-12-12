import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { RealtimeClient } from '@/realtime/realtime-client';
import { Realtime, RealtimeTestProvider } from '@/realtime/RealtimeProvider';
import { Toasts } from '@/ui/feedback';
import { FakePc } from './fake-pc';

export type Answer = unknown | ((body: unknown) => unknown);

/** Answers fetch() from a table such as { 'GET /devices': [...] }. A function can look at the body, or throw a status. */
export function fakeApi(routes: Record<string, Answer>) {
  const calls: { route: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${new URL(url, 'http://localhost').pathname.replace(/^\/api/, '')}`;
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ route, body });
    if (!(route in routes)) return Response.json({ statusCode: 404, message: `No fake for ${route}` }, { status: 404 });
    const answer = routes[route];
    const result = typeof answer === 'function' ? await (answer as (body: unknown) => unknown)(body) : answer;
    if (result instanceof Response) return result;
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
  });
  return calls;
}

export const refuse = (status: number, message: string) => Response.json({ statusCode: status, message, error: 'Error' }, { status });

/** Renders a page with a fake PC behind it, as a signed-in user sees it. */
export function renderPage(element: ReactElement, { path = '/', at = path, pc = new FakePc() }: { path?: string; at?: string; pc?: FakePc } = {}) {
  const client = new RealtimeClient({ current: async () => 'good-token', refresh: async () => null }, '', pc.asSocket());
  client.start();
  const router = createMemoryRouter([{ path, element }, { path: '*', element: <p>Another page</p> }], { initialEntries: [at] });
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RealtimeTestProvider value={new Realtime(client)}>
        <RouterProvider router={router} />
        <Toasts />
      </RealtimeTestProvider>
    </QueryClientProvider>,
  );
  return { ...view, pc, client, router };
}

export const PC = {
  id: new FakePc().hostId,
  name: 'Home gaming PC',
  role: 'host',
  os: 'Windows 11',
  isOnline: true,
  currentMode: 'ai',
  lastSeenAt: '2026-12-12T10:00:00Z',
  createdAt: '2026-12-01T10:00:00Z',
};
