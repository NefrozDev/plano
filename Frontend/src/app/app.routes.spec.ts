import { Type, reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Route, Router, Routes, provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { authenticatedGuard, guestGuard } from './core/auth/auth.guard';
import { SYNAPSE_ACCOUNT_URL } from './core/auth/synapse-account';
import { BROWSER_LOCATION } from './core/browser/browser-location';
import { AppShellComponent } from './shared/ui/app-shell.component';

/** Resolves a lazy loader the way the router does: a default export or the value itself. */
async function load<T>(loader: () => unknown): Promise<T> {
  const loaded = (await loader()) as T | { default: T };
  return loaded && typeof loaded === 'object' && 'default' in loaded ? loaded.default : (loaded as T);
}

/** Every route of the tree, lazy children included, with its full path. */
async function flatten(tree: Routes, parent = ''): Promise<{ path: string; route: Route }[]> {
  const flat: { path: string; route: Route }[] = [];
  for (const route of tree) {
    const path = [parent, route.path].filter(Boolean).join('/');
    flat.push({ path, route });
    const children = route.loadChildren
      ? await load<Routes>(route.loadChildren as () => unknown)
      : route.children;
    if (children) flat.push(...(await flatten(children, path)));
  }
  return flat;
}

describe('app routes', () => {
  it('lazy-loads a real component for every routed screen', async () => {
    const lazy = (await flatten(routes)).filter(({ route }) => route.loadComponent);

    // Login, group setup, dashboard, lists and the agenda/objectives screens.
    expect(lazy.length).toBeGreaterThan(10);
    for (const { path, route } of lazy) {
      const component = await load<Type<unknown>>(route.loadComponent as () => unknown);
      expect(reflectComponentType(component), `/${path}`).not.toBeNull();
    }
  });

  it('keeps sign-in for guests and the rest for signed-in users', () => {
    const guardsOf = (path: string) => routes.find((route) => route.path === path)?.canActivate;

    expect(guardsOf('login')).toEqual([guestGuard]);
    // Plano's own terms screen is gone: the Synapse account's terms cover it.
    expect(routes.find((route) => route.path === 'welcome')?.redirectTo).toBe('');
    // Accounts and their recovery moved to the Synapse account: old links land on the sign-in.
    for (const path of ['register', 'forgot-password', 'reset-password']) {
      expect(routes.find((route) => route.path === path)?.redirectTo, path).toBe('login');
    }
    for (const path of ['agenda', 'objectives']) {
      expect(guardsOf(path), path).toEqual([authenticatedGuard]);
    }
    // The former single-group page now lands on the groups overview.
    expect(routes.find((route) => route.path === 'group/setup')?.redirectTo).toBe('groups');
  });

  it('renders the dashboard, lists and settings inside the shared, guarded shell', () => {
    const shell = routes.find((route) => route.component === AppShellComponent);

    expect(shell?.canActivate).toEqual([authenticatedGuard]);
    expect(shell?.children?.map((child) => child.path)).toEqual(['', 'lists', 'lists/:listId', 'social', 'groups', 'groups/:groupId', 'settings']);
    // A top-level route would win over the shell child and lose the side bar on a computer.
    for (const path of ['settings', 'social', 'groups', 'groups/:groupId']) {
      expect(routes.some((route) => route.path === path), path).toBe(false);
    }
  });

  it("sends /terms to the Synapse account's terms, shared by every app, and stays put", async () => {
    const assign = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes.filter((route) => route.path === 'terms' || route.path === '')),
        { provide: BROWSER_LOCATION, useValue: { assign } },
        { provide: SYNAPSE_ACCOUNT_URL, useValue: 'https://auth.example/account' },
      ],
    });

    const navigated = await TestBed.inject(Router).navigateByUrl('/terms');

    expect(navigated).toBe(false);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('https://auth.example/terms');
  });

  it('keeps the catch-all redirect last so the shell does not swallow feature routes', () => {
    expect(routes[routes.length - 1]).toEqual({ path: '**', redirectTo: '' });
    expect(routes.findIndex((route) => route.path === 'agenda')).toBeLessThan(
      routes.findIndex((route) => route.component === AppShellComponent),
    );
  });
});
