import { HttpTestingController } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { AuthUser } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { providePlanoTesting } from '../../testing/plano-testing';
import { page } from 'vitest/browser';
import { SideNavComponent } from './side-nav.component';

describe('SideNavComponent', () => {
  let fixture: ComponentFixture<SideNavComponent>;
  let element: HTMLElement;
  let user: WritableSignal<AuthUser | null>;

  const sections = () => Array.from(element.querySelectorAll<HTMLAnchorElement>('nav a'));

  beforeEach(() => {
    user = signal<AuthUser | null>({
      id: 'user-1',
      firstName: 'Ada',
      lastName: 'Lovelace',
      username: 'ada',
      email: 'ada@example.com',
      locale: 'fr',
      avatarVersion: null,
      termsAccepted: true,
    });
    TestBed.configureTestingModule({
      imports: [SideNavComponent],
      providers: [...providePlanoTesting(), { provide: AuthService, useValue: { user } }],
    });
    fixture = TestBed.createComponent(SideNavComponent);
    fixture.componentRef.setInput('active', 'lists');
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  /** The notifications a signed-in user loads at once, as the API would answer. */
  async function receive(unread: { friends: number; lists: number; objectives: number; agenda: number }): Promise<void> {
    const store = TestBed.inject(NotificationsStore);
    const loading = store.load();
    for (const request of TestBed.inject(HttpTestingController).match('/api/v1/notifications')) {
      request.flush({ items: [], unread });
    }
    await loading;
    fixture.detectChanges();
  }

  // The store loads the signed-in user's notifications by itself; nothing else may be asked.
  afterEach(() => {
    const http = TestBed.inject(HttpTestingController);
    http.match('/api/v1/notifications');
    http.verify();
  });

  it('links the five sections, named in French, and marks the open one', () => {
    expect(sections().map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Accueil', '/'],
      ['Agenda', '/agenda'],
      ['Listes', '/lists'],
      ['Objectifs', '/objectives'],
      ['Social', '/social'],
    ]);
    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe('Navigation principale');
    expect(element.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(element.querySelector('nav a.active')?.getAttribute('href')).toBe('/lists');
  });

  it('marks no section on a screen of none, and the settings link when they are open', () => {
    fixture.componentRef.setInput('active', null);
    fixture.componentRef.setInput('settingsOpen', true);
    fixture.detectChanges();
    const settings = element.querySelector<HTMLAnchorElement>('a.profile')!;

    expect(element.querySelector('nav [aria-current]')).toBeNull();
    expect(settings.getAttribute('href')).toBe('/settings');
    expect(settings.getAttribute('aria-current')).toBe('page');
    expect(settings.querySelector(':scope > span')?.textContent).toBe('Paramètres');
    // The initials are only a picture: the link is named by its text.
    expect(settings.querySelector('app-user-avatar')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('leads home from the logo, named for screen readers', () => {
    const brand = element.querySelector<HTMLAnchorElement>('a.brand')!;

    expect(brand.getAttribute('href')).toBe('/');
    expect(brand.getAttribute('aria-label')).toBe('Accueil Plano');
  });

  it('counts unread notifications on the sections, as the tab bar does', async () => {
    await receive({ friends: 0, lists: 2, objectives: 0, agenda: 1 });

    expect(sections().map((link) => link.querySelector('.badge')?.textContent ?? null)).toEqual([null, '1', '2', null, null]);
    expect(sections()[2].getAttribute('aria-label')).toBe('Listes, 2 nouveauté(s)');
    expect(sections()[3].getAttribute('aria-label')).toBeNull();
  });

  it('shows no settings link before the account is known', () => {
    user.set(null);
    fixture.detectChanges();

    expect(element.querySelector('a.profile')).toBeNull();
    expect(sections()).toHaveLength(5);
  });

  it('only shows from the desktop breakpoint on, where the tab bar hides', async () => {
    const { innerWidth, innerHeight } = window;
    try {
      await page.viewport(1200, 800);
      expect(getComputedStyle(element).display).toBe('flex');
      await page.viewport(899, 800);
      expect(getComputedStyle(element).display).toBe('none');
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });
});
