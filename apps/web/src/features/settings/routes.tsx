import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/settings', label: 'Settings', icon: 'settings', order: 8 },
  routes: [{ path: '/settings', lazy: async () => ({ Component: (await import('./SettingsPage')).SettingsPage }) }],
};
