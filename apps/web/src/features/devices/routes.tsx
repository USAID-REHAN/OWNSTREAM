import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/devices', label: 'Devices', icon: 'pc', order: 2 },
  routes: [{ path: '/devices', lazy: async () => ({ Component: (await import('./DevicesPage')).DevicesPage }) }],
};
