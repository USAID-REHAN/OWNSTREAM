import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/rules', label: 'Alerts and rules', icon: 'bell', order: 7 },
  routes: [{ path: '/rules', lazy: async () => ({ Component: (await import('./RulesPage')).RulesPage }) }],
};
