import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/stream', label: 'Stream', icon: 'stream', order: 4 },
  routes: [{ path: '/stream', lazy: async () => ({ Component: (await import('./StreamPage')).StreamPage }) }],
};
