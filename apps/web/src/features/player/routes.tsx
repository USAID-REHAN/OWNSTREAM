import type { Feature } from '@/routes';

export const feature: Feature = {
  routes: [{ path: '/stream/:sessionId', lazy: async () => ({ Component: (await import('./PlayerPage')).PlayerPage }) }],
};
