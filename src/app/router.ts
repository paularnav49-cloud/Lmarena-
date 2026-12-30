import type { Route } from '../types';

export const routes: Route[] = ['home', 'island', 'habits', 'shop', 'progress', 'settings'];
export const navRoutes: Route[] = routes;
const allRoutes: Route[] = [...routes, 'achievements', 'missions', 'island-viewer'];
export const routeNames: Record<Route, string> = { home: 'Home', island: 'My Island', habits: 'Habits', shop: 'Shop', progress: 'Progress', settings: 'Settings', achievements: 'Achievements', missions: 'Daily missions', 'island-viewer': 'Island Viewer' };

export function routeFromHash(hash: string): Route {
  const value = hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  return allRoutes.includes(value as Route) ? value as Route : 'home';
}

export function navigate(route: Route): void {
  if (routeFromHash(window.location.hash) === route) {
    window.dispatchEvent(new Event('habitisland:navigate'));
    return;
  }
  window.location.hash = route;
}
