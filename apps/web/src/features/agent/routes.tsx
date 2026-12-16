import type { Feature } from '@/routes';

const lazy = async () => ({ Component: (await import('./AgentPage')).AgentPage });

export const feature: Feature = {
  nav: { to: '/tasks', label: 'Agent', order: 4 },
  routes: [
    { path: '/tasks', lazy },
    { path: '/tasks/:taskId', lazy },
  ],
};
