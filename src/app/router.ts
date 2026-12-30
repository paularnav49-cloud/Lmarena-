import type { Route } from '../types';

export const routes: Route[] = ['home', 'world', 'island', 'habits', 'shop', 'progress', 'settings'];
export const routeNames: Record<Route, string> = { home: 'Home', world: 'World', island: 'My Island', habits: 'Habits', shop: 'Shop', progress: 'Progress', settings: 'Settings' };

export function routeFromHash(hash: string): Route {
  const value = hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  return routes.includes(value as Route) ? value as Route : 'home';
}

export function navigate(route: Route): void {
  if (routeFromHash(window.location.hash) === route) {
    window.dispatchEvent(new Event('habitisland:navigate'));
    return;
  }
  window.location.hash = route;
}
