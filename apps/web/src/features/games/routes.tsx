import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/games', label: 'Games', order: 2 },
  routes: [{ path: '/games', lazy: async () => ({ Component: (await import('./GamesPage')).GamesPage }) }],
};
