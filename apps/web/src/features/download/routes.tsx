import type { Feature } from '@/routes';

export const feature: Feature = {
  nav: { to: '/download', label: 'Download', order: 9 },
  routes: [{ path: '/download', lazy: async () => ({ Component: (await import('./DownloadPage')).DownloadPage }) }],
};
