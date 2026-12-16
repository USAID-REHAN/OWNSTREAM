import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/stream', label: 'Sessions', order: 5 },
  routes: [{ path: '/stream', lazy: async () => ({ Component: (await import('./StreamPage')).StreamPage }) }],
};
