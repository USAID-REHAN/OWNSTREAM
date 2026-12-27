import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/admin', label: 'Admin', order: 9, adminOnly: true },
  routes: [{ path: '/admin', lazy: async () => ({ Component: (await import('./AdminPage')).AdminPage }) }],
};
