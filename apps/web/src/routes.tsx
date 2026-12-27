import type { RouteObject } from 'react-router';

export interface NavItem {
  to: string;
  label: string;
  order: number;
  /** Hidden for everybody else. The server refuses them anyway, see AdminGuard. */
  adminOnly?: boolean;
}

/**
 * Every folder in src/features that has a routes.tsx adds its own pages and menu item, so a new page
 * never needs a change in a file that someone else is working on.
 */
export interface Feature {
  /** Pages for visitors who are not signed in, such as the login page. */
  publicRoutes?: RouteObject[];
  routes?: RouteObject[];
  nav?: NavItem;
}

const features = Object.values(import.meta.glob<Feature>('./features/*/routes.tsx', { eager: true, import: 'feature' }));

export const publicRoutes = features.flatMap((feature) => feature.publicRoutes ?? []);
export const privateRoutes = features.flatMap((feature) => feature.routes ?? []);
export const navItems = features.flatMap((feature) => feature.nav ?? []).sort((a, b) => a.order - b.order);
