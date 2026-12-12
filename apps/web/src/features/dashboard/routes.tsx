import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/', label: 'Dashboard', icon: 'dashboard', order: 1 },
  routes: [{ path: '/', lazy: async () => ({ Component: (await import('./DashboardPage')).DashboardPage }) }],
};
