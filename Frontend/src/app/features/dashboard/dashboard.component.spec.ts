import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { HomeList } from '@plano/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthUser } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { APP_CLOCK } from '../../core/time/dates';
import { AgendaStore } from '../agenda/agenda.store';
import { TEST_TODAY, flushAgendaEvents, flushListReminders, provideSeedData, settle } from '../../testing/plano-testing';
import { listSummary } from '../lists/testing/lists-fixtures';
import { objectiveSummary } from '../objectives/testing/objectives-fixtures';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  let auth: { user: ReturnType<typeof signal<AuthUser | null>> };
  const user: AuthUser = {
    id: 'user-1',
    firstName: 'Ada',
    lastName: 'Lovelace',
    username: 'ada',
    email: 'ada@example.com',
    locale: 'fr',
    avatarVersion: null,
  };

  let http: HttpTestingController;
  const homeList = (changes: Partial<HomeList> = {}): HomeList => ({
    id: 'courses',
    name: 'Courses',
    icon: 'cart',
    color: '#2ecb70',
    role: 'owner',
    removeChecked: false,
    remaining: 7,
    entries: [
      { id: 'milk', name: 'Lait' },
      { id: 'eggs', name: 'Œufs' },
    ],
    ...changes,
  });
  const flushHome = (lists: HomeList[]) => http.expectOne('/api/v1/lists/home').flush(lists);

  beforeEach(async () => {
    auth = { user: signal<AuthUser | null>(user) };
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: APP_CLOCK, useValue: () => new Date(TEST_TODAY) },
        provideSeedData(),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  it('renders the French landing page for the restored user', () => {
    const load = vi.spyOn(TestBed.inject(AgendaStore), 'load');
    const fixture = TestBed.createComponent(DashboardComponent);
    // The week dots need the events and the dated list tasks: loaded once on creation.
    expect(load).toHaveBeenCalledTimes(1);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toContain('Bonjour Ada');
    // In the top bar, right after the logo and before the bell and profile.
    const welcome = element.querySelector('.topbar .welcome');
    expect(welcome?.previousElementSibling?.classList).toContain('brand-mark');
    expect(welcome?.nextElementSibling?.classList).toContain('topbar-actions');
    expect(welcome?.querySelector('p')?.textContent?.trim()).toBe('Voici votre journée');
    expect(element.querySelectorAll('h1').length).toBe(1);
    expect(element.textContent).toContain('Mes objectifs');
    expect(
      Array.from(element.querySelectorAll('app-bottom-nav a')).map((link) => link.getAttribute('href')),
    ).toEqual(['/', '/agenda', '/lists', '/objectives', '/social']);
    expect(element.querySelector('app-bottom-nav a.active')?.textContent).toContain('Accueil');
  });

  it('shows the current week with today highlighted', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const week = (fixture.nativeElement as HTMLElement).querySelector('.week-card')!;

    expect(week.getAttribute('aria-label')).toBe('Semaine du 12 au 18');
    expect(Array.from(week.querySelectorAll('.week-day strong')).map((day) => day.textContent)).toEqual(
      ['12', '13', '14', '15', '16', '17', '18'],
    );
    expect(week.querySelector('.week-day.selected')?.textContent).toContain('jeu');
    // Both names are rendered; the stylesheet picks the full one on a computer.
    expect(week.querySelector('.week-day.selected .long')?.textContent).toBe('jeudi');
    expect(week.querySelector('.week-day.selected .short')?.textContent).toBe('jeu');
    expect(week.querySelector('[aria-current="date"]')).toBe(week.querySelector('.week-day.selected'));
    expect(week.querySelectorAll('[aria-current]')).toHaveLength(1);
    // Titled like the other home sections.
    const section = week.closest('section')!;
    expect(section.querySelector('h2')?.textContent).toBe('Mon agenda');
    expect(section.getAttribute('aria-labelledby')).toBe(section.querySelector('h2')?.id);
  });

  it('opens a day of the week in the agenda', async () => {
    @Component({ template: '' })
    class AgendaStub {}
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'agenda', component: AgendaStub }]);
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const days = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('.week-day');

    expect(Array.from(days).map((day) => day.getAttribute('href'))).toEqual(
      ['12', '13', '14', '15', '16', '17', '18'].map((day) => `/agenda?view=day&date=2026-10-${day}`),
    );
    days[5].click();
    await fixture.whenStable();

    expect(router.url).toBe('/agenda?view=day&date=2026-10-17');
  });

  it('falls back to the username and anonymous display value', () => {
    const component =
      TestBed.createComponent(DashboardComponent).componentInstance;
    auth.user.set({ ...user, firstName: '' });
    expect(component.displayName()).toBe('ada');
    auth.user.set(null);
    expect(component.displayName()).toBe('vous');
  });

  describe('pinned lists', () => {
    it('shows the pinned lists in order under « Mes listes », as cards of the Lists tab with their items', async () => {
      const fixture = TestBed.createComponent(DashboardComponent);
      flushHome([
        homeList(),
        homeList({ id: 'maison', name: 'Maison', color: '#3264ed', remaining: 0, entries: [] }),
      ]);
      http.expectOne('/api/v1/lists').flush([listSummary({ id: 'courses', name: 'Courses', completed: 1, total: 4 })]);
      await settle();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const listsSection = element.querySelector('.lists-section') as HTMLElement;
      const sections = Array.from(listsSection.querySelectorAll<HTMLElement>('.home-list'));

      expect(listsSection.querySelector('h2')?.textContent).toBe('Mes listes');
      expect(listsSection.getAttribute('aria-labelledby')).toBe(listsSection.querySelector('h2')?.id);
      // Each list is a heading under « Mes listes », naming its card.
      expect(sections.map((section) => section.querySelector('h3')?.textContent)).toEqual(['Courses', 'Maison']);
      expect(sections[0].getAttribute('aria-labelledby')).toBe(sections[0].querySelector('h3')?.id);
      expect(sections[0].style.getPropertyValue('--list-color')).toBe('#2ecb70');
      expect(sections[0].style.getPropertyValue('--list-surface')).toContain('#2ecb70');
      expect(sections[0].querySelector('app-list-icon')).not.toBeNull();
      // The card opens the list, like on the Lists tab.
      expect(sections.map((section) => section.querySelector('.list-head')?.getAttribute('href'))).toEqual(['/lists/courses', '/lists/maison']);
      expect(sections[0].querySelector('.list-copy small')?.textContent).toContain('7 à faire');
      expect(sections[0].querySelector('.list-progress b')?.textContent).toBe('1 / 4');
      expect((sections[0].querySelector('.list-progress em') as HTMLElement).style.width).toBe('25%');
      expect(Array.from(sections[0].querySelectorAll('label')).map((label) => label.textContent?.trim())).toEqual([
        'Lait',
        'Œufs',
      ]);
      // 7 unchecked, 2 shown: the rest is one tap away.
      expect(sections[0].querySelector('.card-link')?.textContent).toContain('+ 5 de plus');
      // Nothing left to do: the card says so, with no empty item area; no count without its summary.
      expect(sections[1].querySelector('.list-copy small')?.textContent).toContain('Tout est fait');
      expect(sections[1].querySelector('.entries')).toBeNull();
      expect(sections[1].querySelector('.list-progress')).toBeNull();
      expect(element.querySelector('.home-hint')).toBeNull();
      // Lists come before the objectives.
      expect(element.querySelector('.dashboard-section:last-of-type h2')?.textContent).toBe('Mes objectifs');
    });

    it('opens the list when its card is clicked', async () => {
      @Component({ template: '' })
      class ListPageStub {}
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: 'lists/:id', component: ListPageStub }]);
      const fixture = TestBed.createComponent(DashboardComponent);
      flushHome([homeList(), homeList({ id: 'maison', name: 'Maison' })]);
      await settle();
      fixture.detectChanges();
      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('.home-list .list-head');

      cards[1].click();
      await fixture.whenStable();

      expect(router.url).toBe('/lists/maison');
    });

    it('ticks an item once, then shows the refreshed list', async () => {
      const fixture = TestBed.createComponent(DashboardComponent);
      flushHome([homeList()]);
      await settle();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const boxes = () => Array.from(element.querySelectorAll<HTMLInputElement>('.home-list input'));

      boxes()[0].click();
      boxes()[1].click();
      fixture.detectChanges();
      expect(boxes().every((box) => box.disabled)).toBe(true);
      const tick = http.expectOne('/api/v1/lists/courses/entries/milk');
      expect(tick.request.method).toBe('PATCH');
      expect(tick.request.body).toEqual({ done: true });
      http.expectNone('/api/v1/lists/courses/entries/eggs');
      tick.flush({ id: 'milk', done: true });
      await settle();
      flushHome([homeList({ remaining: 6, entries: [{ id: 'eggs', name: 'Œufs' }] })]);
      await settle();
      fixture.detectChanges();

      expect(boxes()).toHaveLength(1);
      expect(boxes()[0].disabled).toBe(false);
      expect(element.querySelector('.home-list label')?.textContent).toContain('Œufs');
    });

    it('lets viewers see a pinned list without ticking it', async () => {
      const fixture = TestBed.createComponent(DashboardComponent);
      flushHome([homeList({ role: 'viewer' })]);
      await settle();
      fixture.detectChanges();

      const boxes = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('.home-list input');
      expect(Array.from(boxes).every((box) => box.disabled)).toBe(true);
    });

    it('explains how to pin a list once it knows none is pinned, and has no default list', async () => {
      const fixture = TestBed.createComponent(DashboardComponent);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      // Still loading: no hint yet.
      expect(element.querySelector('.home-hint')).toBeNull();

      flushHome([]);
      await settle();
      fixture.detectChanges();

      const hint = element.querySelector('.home-hint') as HTMLAnchorElement;
      expect(hint.getAttribute('href')).toBe('/lists');
      expect(element.querySelector('.tasks-card')).toBeNull();
      expect(element.textContent).not.toContain('À faire');
    });
  });

  it('opens Settings from the profile picture, or the initials without one', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector('.profile-button') as HTMLAnchorElement;

    expect(link.getAttribute('href')).toBe('/settings');
    // Named by hidden text that contains no initials (WCAG 2.5.3): the avatar is only a picture.
    expect(link.querySelector('.visually-hidden')?.textContent?.trim()).toBe('Ouvrir les paramètres');
    expect(link.hasAttribute('aria-label')).toBe(false);
    expect(link.querySelector('app-user-avatar')?.getAttribute('aria-hidden')).toBe('true');
    expect(link.querySelector('app-user-avatar')?.textContent?.trim()).toBe('AL');
    expect(link.querySelector('img')).toBeNull();

    auth.user.set({ ...user, avatarVersion: 42 });
    fixture.detectChanges();
    expect(link.querySelector('img')?.getAttribute('src')).toBe('/api/v1/users/user-1/avatar?v=42');
  });

  it('puts the bell next to the profile picture, which carries no badge of its own', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector('.profile-button') as HTMLAnchorElement;

    expect(element.querySelector('.topbar-actions app-notifications-bell + .profile-button')).toBe(link);
    expect(link.querySelector('.badge')).toBeNull();
    expect(link.textContent?.trim()).toContain('Ouvrir les paramètres');
  });

  it('shows no profile link while nobody is signed in', () => {
    auth.user.set(null);
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('.profile-button')).toBeNull();
  });

  it('has no agenda preview, but marks the week days that have agenda items', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    flushAgendaEvents();
    flushListReminders();
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('.agenda-card')).toBeNull();
    expect(element.textContent).not.toContain('Rien de prévu');
    // No pinned list yet: « Mes listes » only explains how to pin one.
    expect(Array.from(element.querySelectorAll('.dashboard-section h2')).map((h2) => h2.textContent)).toEqual([
      'Mon agenda',
      'Mes listes',
      'Mes objectifs',
    ]);
    // Thursday 15 October has agenda items, list reminders included.
    const dot = element.querySelector('.week-day.selected i');
    // An image named in the page's language, not a bare <i> with a label (WCAG 4.1.2).
    expect(dot?.getAttribute('role')).toBe('img');
    expect(dot?.getAttribute('aria-label')).toBe('Un événement prévu');
  });

  it('leads from each section title to its tab', async () => {
    @Component({ template: '' })
    class TabStub {}
    const router = TestBed.inject(Router);
    router.resetConfig(['agenda', 'lists', 'objectives'].map((path) => ({ path, component: TabStub })));
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const links = Array.from(element.querySelectorAll<HTMLAnchorElement>('.dashboard-section h2 a'));

    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Mon agenda', '/agenda'],
      ['Mes listes', '/lists'],
      ['Mes objectifs', '/objectives'],
    ]);
    // The chevron is decoration: the link is named by the title alone.
    expect(links.every((link) => link.querySelector('svg')?.getAttribute('aria-hidden') === 'true')).toBe(true);

    links[2].click();
    await fixture.whenStable();
    expect(router.url).toBe('/objectives');
  });

  it('spaces the home cards and their headings the same way', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    flushHome([homeList()]);
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const style = (selector: string) => getComputedStyle(element.querySelector(selector) as HTMLElement);
    const cards = ['.home-list .list-head', '.goals-card'].map((selector) => style(selector).paddingTop);
    const headings = Array.from(element.querySelectorAll<HTMLElement>('.dashboard-section .section-heading'))
      .map((heading) => getComputedStyle(heading).marginBottom);

    expect(cards.every((padding) => padding !== '0px')).toBe(true);
    expect(headings.length).toBe(3);
    expect(new Set(headings).size).toBe(1);
  });

  it('shows the objectives the user pinned, in their order, linked to their pages', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    // Nothing to say while loading.
    expect(element.querySelector('.goals-card .card-link')).toBeNull();

    http.expectOne('/api/v1/objectives/home').flush([
      objectiveSummary({ id: 'run', title: 'Courir', percent: 65, dueDate: '2026-11-30' }),
      objectiveSummary({ id: 'trip', title: 'Voyage' }),
      objectiveSummary({ id: 'done', title: 'Fini', status: 'completed', percent: 100 }),
    ]);
    await settle();
    fixture.detectChanges();
    const goals = element.querySelectorAll('.goals-card .goal');

    expect(goals.length).toBe(3);
    expect(goals[0].getAttribute('href')).toBe('/objectives/run');
    expect(goals[0].textContent).toContain('65%');
    expect(goals[0].textContent).toContain('Échéance : 30 nov. 2026');
    expect(goals[0].querySelector('.progress')).not.toBeNull();
    // No completion bar on this one: no empty bar either.
    expect(goals[1].querySelector('.progress')).toBeNull();
    expect(goals[1].querySelector('b')).toBeNull();
    expect(goals[2].querySelector('app-objective-icon')?.classList).toContain('completed');
  });

  it('explains how to pin an objective when none is', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    http.expectOne('/api/v1/objectives/home').flush([]);
    await settle();
    fixture.detectChanges();

    const hint = (fixture.nativeElement as HTMLElement).querySelector('.goals-card .card-link');
    expect(hint?.getAttribute('href')).toBe('/objectives');
    expect(hint?.textContent).toContain('avec la maison en haut de sa page');
  });
});
