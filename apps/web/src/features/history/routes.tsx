import type { Feature } from '@/routes';

/** No menu item: the Settings and Rules pages link to it. */
export const feature: Feature = {
  routes: [{ path: '/history', lazy: async () => ({ Component: (await import('./HistoryPage')).HistoryPage }) }],
};
