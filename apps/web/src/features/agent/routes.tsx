import type { Feature } from '@/routes';

const lazy = async () => ({ Component: (await import('./AgentPage')).AgentPage });

export const feature: Feature = {
  nav: { to: '/tasks', label: 'Agent tasks', icon: 'tasks', order: 6 },
  routes: [
    { path: '/tasks', lazy },
    { path: '/tasks/:taskId', lazy },
  ],
};
