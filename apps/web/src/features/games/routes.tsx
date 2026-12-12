import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/games', label: 'Game library', icon: 'games', order: 3 },
  routes: [{ path: '/games', lazy: async () => ({ Component: (await import('./GamesPage')).GamesPage }) }],
};
