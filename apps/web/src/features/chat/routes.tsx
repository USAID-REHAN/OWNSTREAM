import type { Feature } from '@/routes';

const lazy = async () => ({ Component: (await import('./ChatPage')).ChatPage });

export const feature: Feature = {
  nav: { to: '/chat', label: 'AI chat', icon: 'chat', order: 5 },
  routes: [
    { path: '/chat', lazy },
    { path: '/chat/:conversationId', lazy },
  ],
};
