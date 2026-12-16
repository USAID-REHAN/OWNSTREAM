import type { Feature } from '@/routes';

const lazy = async () => ({ Component: (await import('./ChatPage')).ChatPage });

export const feature: Feature = {
  nav: { to: '/chat', label: 'Chat', order: 3 },
  routes: [
    { path: '/chat', lazy },
    { path: '/chat/:conversationId', lazy },
  ],
};
