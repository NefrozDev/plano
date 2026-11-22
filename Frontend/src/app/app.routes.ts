import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { authenticatedGuard, guestGuard } from './core/auth/auth.guard';
import { SYNAPSE_TERMS_URL } from './core/auth/synapse-account';
import { BROWSER_LOCATION } from './core/browser/browser-location';
import { AppShellComponent } from './shared/ui/app-shell.component';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then(
        (component) => component.LoginComponent,
      ),
    title: 'titles.login',
  },
  // Plano's own terms, once asked for there, gave way to the Synapse account's.
  { path: 'welcome', redirectTo: '' },
  // Accounts, passwords and their recovery moved to the Synapse account.
  { path: 'register', redirectTo: 'login' },
  { path: 'forgot-password', redirectTo: 'login' },
  { path: 'reset-password', redirectTo: 'login' },
  {
    // The terms of every Synapse app, Plano's included, live with the account.
    path: 'terms',
    canActivate: [
      () => {
        inject(BROWSER_LOCATION).assign(inject(SYNAPSE_TERMS_URL));
        return false;
      },
    ],
    children: [],
  },
  // Former single-group page, still reached from older links.
  { path: 'group/setup', redirectTo: 'groups' },
  {
    path: 'agenda',
    canActivate: [authenticatedGuard],
    loadChildren: () =>
      import('./features/agenda/agenda.routes').then(
        (routes) => routes.AGENDA_ROUTES,
      ),
  },
  {
    path: 'objectives',
    canActivate: [authenticatedGuard],
    loadChildren: () =>
      import('./features/objectives/objectives.routes').then(
        (routes) => routes.OBJECTIVES_ROUTES,
      ),
  },
  {
    // Top-level screens without their own route file share the phone-frame shell.
    path: '',
    component: AppShellComponent,
    canActivate: [authenticatedGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then(
            (component) => component.DashboardComponent,
          ),
        title: 'titles.home',
      },
      {
        path: 'lists',
        loadComponent: () =>
          import('./features/lists/lists.component').then(
            (component) => component.ListsComponent,
          ),
        title: 'titles.lists',
      },
      {
        path: 'lists/:listId',
        loadComponent: () =>
          import('./features/lists/list-detail/list-detail.component').then(
            (component) => component.ListDetailComponent,
          ),
        title: 'titles.list',
      },
      {
        path: 'social',
        loadComponent: () =>
          import('./features/social/social.component').then(
            (component) => component.SocialComponent,
          ),
        title: 'titles.social',
      },
      {
        path: 'groups',
        loadComponent: () =>
          import('./features/groups/groups-overview/groups-overview.component').then(
            (component) => component.GroupsOverviewComponent,
          ),
        title: 'titles.groups',
      },
      {
        path: 'groups/:groupId',
        loadComponent: () =>
          import('./features/groups/group-detail/group-detail.component').then(
            (component) => component.GroupDetailComponent,
          ),
        title: 'titles.group',
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings.component').then(
            (component) => component.SettingsComponent,
          ),
        title: 'titles.settings',
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
