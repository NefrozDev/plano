import type { MockInstance } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import type { ListMember } from '@plano/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LIST_ICON_SHAPES } from './ui/list-icons';
import { Router } from '@angular/router';
import { emptyNotifications, providePlanoTesting, settle } from '../../testing/plano-testing';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { notification } from '../../testing/notifications-fixtures';
import { ListsComponent, caption } from './lists.component';
import { WHEEL_SWIPE_END_MS } from '../../shared/ui/swipe-to-delete';
import { ListsStore } from './lists.store';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { OWNER_ID, listDetail, listSettings, listSummary } from './testing/lists-fixtures';

const me: ListMember = { id: OWNER_ID, name: 'Ada Lovelace', avatarVersion: null, role: 'owner' };

describe('ListsComponent', () => {
  let fixture: ComponentFixture<ListsComponent>;
  let component: ListsComponent;
  let element: HTMLElement;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [ListsComponent], providers: providePlanoTesting() });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ListsComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;

    http.expectOne('/api/v1/lists').flush([
      listSummary({ id: 'courses', name: 'Courses', memberCount: 2 }),
      listSummary({ id: 'maison', name: 'Maison', memberCount: 1, members: [me] }),
      listSummary({
        id: 'cadeaux',
        name: 'Cadeaux',
        ownership: 'shared',
        role: 'viewer',
        members: [{ id: 'user-cyd', name: 'Cyd Martin', avatarVersion: 55, role: 'owner' }, { ...me, role: 'viewer' }],
      }),
      listSummary({ id: 'ete', name: 'Été', archived: true }),
    ]);
    http.expectOne('/api/v1/settings/lists').flush(listSettings());
    await settle();
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('renders the lists from the API with sharing captions and the shared navigation', () => {
    expect(element.querySelector('h1')?.textContent).toBe('Listes');
    // Under the title: the three lists in use, not the archived one.
    expect(element.querySelector('.lists-header .tab-title h1 + .tab-subtitle')?.textContent).toBe('3 listes');
    const captions = Array.from(element.querySelectorAll('.list-copy small')).map((caption) => caption.textContent);
    expect(captions).toEqual(['Partagée avec Bob Martin', 'Privée', 'Partagée par Cyd Martin']);
    // Avatars of whom it is shared with, or of who shared it; none for a private list.
    const avatars = (listId: string) =>
      Array.from(element.querySelectorAll(`.list-item[data-list-id="${listId}"] .list-sharing .avatar`)).map(
        (avatar) => avatar.textContent?.trim(),
      );
    expect(avatars('courses')).toEqual(['BM']);
    expect(avatars('maison')).toEqual([]);
    // Cyd has a picture: see below.
    expect(avatars('cadeaux')).toEqual(['']);
    expect(
      element.querySelector('.list-item[data-list-id="cadeaux"] app-avatar-stack [role="img"]')?.getAttribute('aria-label'),
    ).toBe('Partagée par Cyd Martin');
    expect(element.querySelector('.list-progress b')?.textContent).toBe('2 / 6');
    expect(element.querySelector('app-bottom-nav a.active')?.getAttribute('href')).toBe('/lists');
    // Each card draws its list's icon through the shared component.
    expect(
      Array.from(element.querySelectorAll('.list-item[data-list-id="courses"] .list-icon path'), (path) => path.getAttribute('d')),
    ).toEqual([...LIST_ICON_SHAPES.cart.paths]);
    // Search sits right next to the settings, as on the agenda and objectives screens.
    const search = element.querySelector('.header-actions [aria-label="Rechercher une liste"]');
    expect(search?.nextElementSibling?.classList).toContain('action-button');
    // Notifications live in the home page bell and on the tabs, not here.
    expect(element.querySelector('.notifications-link')).toBeNull();
    expect(element.querySelector('[aria-label^="Notifications"]')).toBeNull();
  });

  it('puts the yellow dot on the lists with unread news, until they are read', async () => {
    const notifications = TestBed.inject(NotificationsStore);
    const loading = notifications.load();
    http.expectOne('/api/v1/notifications').flush({
      items: [
        notification({ id: 'a', targetId: 'cadeaux', kind: 'list.invited', itemIds: [] }),
        notification({ id: 'b', targetId: 'maison', read: true }),
      ],
      unread: { ...emptyNotifications().unread, lists: 1 },
    });
    await loading;
    fixture.detectChanges();
    const marked = () =>
      [...element.querySelectorAll('.list-item')].filter((item) => item.querySelector('.list-card app-news-dot')).map((item) => item.getAttribute('data-list-id'));

    expect(marked()).toEqual(['cadeaux']);
    // In the card's name for screen readers.
    expect(element.querySelector('[data-list-id="cadeaux"] .list-card [role="img"]')?.getAttribute('aria-label')).toBe('Nouveau');

    void notifications.markRead('lists', 'cadeaux');
    http.expectOne('/api/v1/notifications/read').flush(null);
    fixture.detectChanges();
    expect(marked()).toEqual([]);
  });

  it('names a few people a list is shared with, and counts the rest', () => {
    const shared = (...names: string[]) =>
      caption(
        listSummary({
          members: [me, ...names.map((name, index) => ({ id: `user-${index}`, name, avatarVersion: null, role: 'editor' as const }))],
        }),
      );

    expect(shared('Bob Martin', 'Cyd Durand')).toBe('Partagée avec Bob et Cyd');
    expect(shared('Bob Martin', 'Cyd Durand', 'Dan Petit')).toBe('Partagée avec Bob, Cyd et Dan');
    expect(shared('Bob Martin', 'Cyd Durand', 'Dan Petit', 'Eve Roux')).toBe('Partagée avec Bob, Cyd et 2 autres');
    // An owner the app cannot name still reads sensibly.
    expect(caption(listSummary({ ownership: 'shared', members: [] }))).toBe('Partagée avec vous');
  });

  it('shows the picture of who shared a list, not their initials', () => {
    component.selectFilter('shared');
    fixture.detectChanges();

    const avatar = (fixture.nativeElement as HTMLElement).querySelector('.list-item app-avatar-stack .avatar') as HTMLElement;
    expect(avatar.querySelector('img')?.getAttribute('src')).toBe('/api/v1/users/user-cyd/avatar?v=55');
    expect(avatar.textContent?.trim()).toBe('');
    expect(avatar.getAttribute('title')).toBe('Cyd Martin');
  });

  it('filters personal, shared and archived lists', () => {
    const names = () => component.cards().map(({ list }) => list.name);

    component.selectFilter('mine');
    expect(names()).toEqual(['Courses', 'Maison']);
    component.selectFilter('shared');
    expect(names()).toEqual(['Cadeaux']);
    component.selectFilter('archived');
    expect(names()).toEqual(['Été']);
  });

  it('searches the lists of the active category by name, ignoring case and accents', () => {
    const names = () => Array.from(element.querySelectorAll('.list-copy strong')).map((name) => name.textContent);
    const search = element.querySelector('.search-button') as HTMLButtonElement;
    expect(element.querySelector('.lists-search')).toBeNull();

    search.click();
    fixture.detectChanges();
    const input = element.querySelector('.lists-search input') as HTMLInputElement;
    expect(search.getAttribute('aria-expanded')).toBe('true');
    input.value = 'COU';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['Courses']);

    component.selectFilter('archived');
    input.value = 'ete';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['Été']);

    input.value = 'zzz';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual([]);
    expect(element.querySelector('.empty-state')?.textContent).toContain('Aucune liste ne correspond à « zzz »');

    // Escape closes the search and forgets the query.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(element.querySelector('.lists-search')).toBeNull();
    expect(component.query()).toBe('');
    expect(names()).toEqual(['Été']);
  });

  it('shows nothing, not even a message, for an empty category', async () => {
    // Reload without the archived list.
    void TestBed.inject(ListsStore).loadLists();
    http.expectOne('/api/v1/lists').flush([listSummary({ id: 'courses', name: 'Courses' })]);
    await settle();
    component.selectFilter('archived');
    fixture.detectChanges();

    expect(element.querySelectorAll('.list-card')).toHaveLength(0);
    expect(element.querySelector('.empty-state')).toBeNull();
    expect(element.querySelector('.new-list-button')).not.toBeNull();
  });

  it('shows a lone overview action as its own button instead of a menu', () => {
    expect(element.querySelector('.more-button')).toBeNull();
    const settings = element.querySelector('.action-button') as HTMLButtonElement;
    expect(settings.getAttribute('aria-label')).toBe('Paramètres');

    settings.click();
    fixture.detectChanges();

    expect(element.querySelector('.settings-panel')).not.toBeNull();
    expect(component.menuOpen()).toBe(false);
  });

  it('gathers several overview actions behind the more-options menu', async () => {
    // A fresh page, given a second action before its first render.
    fixture = TestBed.createComponent(ListsComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    (component as unknown as { actions: unknown[] }).actions = [
      { id: 'settings', label: 'Paramètres' },
      { id: 'other', label: 'Autre' },
    ];
    http.expectOne('/api/v1/lists').flush([listSummary({ id: 'courses', name: 'Courses' })]);
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('.action-button')).toBeNull();

    const more = element.querySelector('.more-button') as HTMLButtonElement;
    more.click();
    fixture.detectChanges();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    const items = Array.from(element.querySelectorAll<HTMLButtonElement>('.overview-menu button'));
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Paramètres', 'Autre']);

    items[0].click();
    fixture.detectChanges();
    expect(element.querySelector('.overview-menu')).toBeNull();
    expect(element.querySelector('.settings-panel')).not.toBeNull();
  });

  describe('reordering', () => {
    const order = () => Array.from(element.querySelectorAll<HTMLElement>('.list-item')).map((item) => item.dataset['listId']);
    const handle = (listId: string) =>
      element.querySelector(`.list-item[data-list-id="${listId}"] .drag-handle`) as HTMLButtonElement;
    const pointer = (type: string, target: Element, x = 0, y = 0) =>
      target.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    /**
     * What lies under the pointer is the browser's business: the specs say which
     * card it is, instead of depending on the test page's size and layout.
     */
    let under: Element | null = null;
    let elementFromPoint: MockInstance<Document['elementFromPoint']>;
    /** Puts the pointer over a card's name; returns arbitrary coordinates for the event. */
    const centre = (listId: string) => {
      under = element.querySelector(`.list-item[data-list-id="${listId}"] .list-copy strong`);
      return [120, 340] as const;
    };

    beforeEach(() => {
      under = null;
      elementFromPoint = vi.spyOn(document, 'elementFromPoint').mockImplementation(() => under);
    });

    afterEach(() => elementFromPoint.mockRestore());

    it('drags a list by its handle onto another card and saves the order on drop', () => {
      expect(order()).toEqual(['courses', 'maison', 'cadeaux']);
      const grip = handle('cadeaux');
      expect(grip.getAttribute('aria-label')).toBe('Déplacer la liste Cadeaux (flèches pour changer sa place)');
      grip.setPointerCapture = vi.fn();

      pointer('pointerdown', grip);
      fixture.detectChanges();
      expect(grip.setPointerCapture).toHaveBeenCalledExactlyOnceWith(1);
      expect(element.querySelector('.list-item.dragging')?.getAttribute('data-list-id')).toBe('cadeaux');
      pointer('pointermove', grip, ...centre('courses'));
      fixture.detectChanges();
      expect(elementFromPoint).toHaveBeenLastCalledWith(120, 340);
      expect(order()).toEqual(['cadeaux', 'courses', 'maison']);
      http.expectNone('/api/v1/lists/order');

      pointer('pointerup', grip);
      fixture.detectChanges();

      const save = http.expectOne('/api/v1/lists/order');
      expect(save.request.body).toEqual({ listIds: ['cadeaux', 'courses', 'maison', 'ete'] });
      save.flush(null, { status: 204, statusText: 'No Content' });
      expect(element.querySelector('.list-item.dragging')).toBeNull();
    });

    it('saves nothing for a drag that moved nothing, and ignores moves without a drag', () => {
      pointer('pointermove', element, ...centre('maison'));
      // Not dragging: the page is not even searched.
      expect(elementFromPoint).not.toHaveBeenCalled();
      const grip = handle('courses');
      grip.setPointerCapture = vi.fn();
      pointer('pointerdown', grip);
      pointer('pointermove', grip, ...centre('courses'));
      pointer('pointerup', grip);
      pointer('pointerup', grip);

      http.expectNone('/api/v1/lists/order');
      expect(order()).toEqual(['courses', 'maison', 'cadeaux']);
    });

    it('moves a list with the arrow keys of its handle, past visible neighbours only', () => {
      const key = (listId: string, name: string) => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        handle(listId).dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };

      expect(key('maison', 'ArrowDown')).toBe(true);
      expect(order()).toEqual(['courses', 'cadeaux', 'maison']);
      expect(http.expectOne('/api/v1/lists/order').request.body).toEqual({
        listIds: ['courses', 'cadeaux', 'maison', 'ete'],
      });

      // Already first, or a key that is not an arrow: nothing happens.
      expect(key('courses', 'ArrowUp')).toBe(true);
      expect(key('courses', 'Enter')).toBe(false);
      http.expectNone('/api/v1/lists/order');
      expect(order()).toEqual(['courses', 'cadeaux', 'maison']);
    });
  });

  it('lets a press on a grip reach the grip, not the card under it, in both views', () => {
    // These global rules are scoped to the app-lists tag, which the test root lacks.
    const scope = document.body.appendChild(document.createElement('app-lists'));
    scope.appendChild(element);
    try {
      const gripOnTop = () => {
        const grip = element.querySelector('.list-item .drag-handle') as HTMLElement;
        const { left, top, width, height } = grip.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2) === grip;
      };
      expect(gripOnTop()).toBe(true);

      (element.querySelector('app-view-switch .grid') as HTMLButtonElement).click();
      fixture.detectChanges();
      http.expectOne('/api/v1/settings/lists').flush(listSettings({ defaultView: 'grid' }));
      fixture.detectChanges();

      expect(gripOnTop()).toBe(true);
    } finally {
      scope.remove();
    }
  });

  it('switches to the grid layout from the right of the header and saves it as the default view', () => {
    const header = element.querySelector('.lists-header') as HTMLElement;
    expect(header.firstElementChild?.firstElementChild?.tagName).toBe('H1');
    expect(header.querySelector('.header-actions')?.lastElementChild?.tagName).toBe('APP-VIEW-SWITCH');
    expect(header.querySelector('.header-actions app-view-switch .list')?.getAttribute('aria-pressed')).toBe('true');
    (header.querySelector('.header-actions app-view-switch .grid') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(element.querySelector('.lists-content')?.classList).toContain('grid-view');
    const request = http.expectOne('/api/v1/settings/lists');
    expect(request.request.body).toEqual({ defaultView: 'grid' });
    request.flush(listSettings({ defaultView: 'grid' }));
  });

  it('wraps a long name inside its card in the grid layout, up to three lines', () => {
    (element.querySelector('app-view-switch .grid') as HTMLButtonElement).click();
    fixture.detectChanges();
    http.expectOne('/api/v1/settings/lists').flush(listSettings({ defaultView: 'grid' }));
    fixture.detectChanges();
    element.style.display = 'block';
    element.style.width = '360px';
    const card = element.querySelector('.list-item[data-list-id="courses"] .list-card') as HTMLElement;
    const name = card.querySelector('.list-copy strong') as HTMLElement;
    const oneLine = name.getBoundingClientRect().height;

    name.textContent = 'Quand les listes sont en format cube et que le titre est trop long, il passe à la ligne';
    const wrapped = name.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    expect(wrapped.height).toBeGreaterThan(oneLine * 1.5);
    expect(wrapped.left).toBeGreaterThanOrEqual(box.left);
    expect(wrapped.right).toBeLessThanOrEqual(box.right);

    // One endless word breaks too, and a very long name stops at three lines.
    name.textContent = 'x'.repeat(500);
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right);
    expect(name.getBoundingClientRect().height).toBeLessThanOrEqual(oneLine * 3.5);
  });

  it('opens the settings and applies overview preferences', () => {
    component.openSettings();
    component.toggleSetting('showCounts');
    http.expectOne('/api/v1/settings/lists').flush(listSettings({ showCounts: false }));
    fixture.detectChanges();

    expect(element.querySelector('.settings-panel')).not.toBeNull();
    expect(element.querySelector('.list-progress b')).toBeNull();
  });

  describe('opening and swiping cards', () => {
    let navigate: MockInstance<Router['navigate']>;
    let ask: MockInstance<ConfirmService['ask']>;
    const card = (listId: string) =>
      element.querySelector(`.list-item[data-list-id="${listId}"] .list-card`) as HTMLButtonElement;
    const pointer = (target: Element, type: string, clientX: number) =>
      target.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, bubbles: true, cancelable: true }));
    const swipe = (target: Element, from: number, to: number) => {
      target.setPointerCapture = vi.fn();
      pointer(target, 'pointerdown', from);
      pointer(target, 'pointermove', (from + to) / 2);
      pointer(target, 'pointermove', to);
      fixture.detectChanges();
      pointer(target, 'pointerup', to);
      // The browser ends a swipe with a click on the card.
      (target as HTMLElement).click();
      fixture.detectChanges();
    };

    beforeEach(() => {
      navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask');
    });

    it('opens a list on a tap', () => {
      card('courses').click();

      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/lists', 'courses']);
      expect(ask).not.toHaveBeenCalled();
    });

    it('asks before deleting an own list swiped left, then deletes it, without opening it', async () => {
      ask.mockResolvedValue(true);

      swipe(card('courses'), 300, 200);
      await settle();

      expect(navigate).not.toHaveBeenCalled();
      expect(ask).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ heading: 'Supprimer la liste ?', confirmLabel: 'Supprimer', tone: 'danger' }),
      );
      expect(ask.mock.lastCall![0].message).toContain('« Courses »');
      http.expectOne({ method: 'DELETE', url: '/api/v1/lists/courses' }).flush(null);
      await settle();
      fixture.detectChanges();
      expect(element.querySelector('.list-item[data-list-id="courses"]')).toBeNull();
    });

    it('keeps the list when the deletion is cancelled, or the swipe too short', async () => {
      ask.mockResolvedValue(false);

      swipe(card('courses'), 300, 200);
      await settle();
      swipe(card('maison'), 300, 280);
      await settle();

      expect(ask).toHaveBeenCalledTimes(1);
      http.expectNone({ method: 'DELETE', url: '/api/v1/lists/courses' });
      expect(card('courses')).not.toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('does not slide lists shared with the user, who cannot delete them', () => {
      expect(element.querySelector('.list-item[data-list-id="cadeaux"] .delete-list')).toBeNull();

      swipe(card('cadeaux'), 300, 150);

      expect(ask).not.toHaveBeenCalled();
      expect(card('cadeaux').style.transform).toBe('');
      // A tap still opens it.
      card('cadeaux').click();
      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/lists', 'cadeaux']);
    });

    it('follows a two-finger touchpad swipe, keeping it from the browser, and asks once it ends', async () => {
      ask.mockResolvedValue(false);
      const wheel = (deltaX: number, deltaY = 0) => {
        const event = new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true });
        card('courses').dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };

      // Vertical scrolling stays the page's.
      expect(wheel(2, 40)).toBe(false);
      expect(wheel(12)).toBe(true);
      expect(wheel(12)).toBe(true);
      expect(wheel(12)).toBe(true);
      expect(card('courses').style.transform).toBe('translateX(-36px)');
      expect(ask).not.toHaveBeenCalled();

      await new Promise((resolve) => setTimeout(resolve, WHEEL_SWIPE_END_MS + 50));
      fixture.detectChanges();

      expect(ask).toHaveBeenCalledTimes(1);
      expect(card('courses').style.transform).toBe('');
      // No click follows a touchpad swipe: the next tap opens the list.
      card('courses').click();
      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/lists', 'courses']);
    });

    it('explains, without sliding, that only the owner deletes a list shared with the user', async () => {
      const event = new WheelEvent('wheel', { deltaX: 80, bubbles: true, cancelable: true });

      card('cadeaux').dispatchEvent(event);
      fixture.detectChanges();
      expect(card('cadeaux').style.transform).toBe('');
      await new Promise((resolve) => setTimeout(resolve, WHEEL_SWIPE_END_MS + 50));
      fixture.detectChanges();

      expect(ask).not.toHaveBeenCalled();
      expect(component.notice()).toBe('Seule la personne qui a créé cette liste peut la supprimer.');
      expect(element.textContent).toContain('Seule la personne qui a créé cette liste peut la supprimer.');
      // With a finger or the mouse too, and the click ending that swipe opens nothing.
      component.notice.set('');
      swipe(card('cadeaux'), 300, 150);
      expect(component.notice()).toBe('Seule la personne qui a créé cette liste peut la supprimer.');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('still follows a touchpad swipe after a press released outside its card', async () => {
      ask.mockResolvedValue(false);
      // Pressed on a card, then let go elsewhere: no pointerup reaches the card.
      card('maison').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 200, bubbles: true }));

      const event = new WheelEvent('wheel', { deltaX: 60, bubbles: true, cancelable: true });
      card('courses').dispatchEvent(event);
      fixture.detectChanges();

      expect(event.defaultPrevented).toBe(true);
      expect(card('courses').style.transform).toBe('translateX(-58px)');
      await new Promise((resolve) => setTimeout(resolve, WHEEL_SWIPE_END_MS + 50));
      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.lastCall![0].message).toContain('« Courses »');
    });

    it('asks to delete an own list with the Delete key, and not a shared one', () => {
      const press = (listId: string) =>
        card(listId).dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));

      press('cadeaux');
      expect(ask).not.toHaveBeenCalled();
      press('courses');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.lastCall![0].message).toContain('« Courses »');
    });

    it('also deletes from the uncovered delete button', async () => {
      ask.mockResolvedValue(true);
      const button = element.querySelector('.list-item[data-list-id="maison"] .delete-list') as HTMLButtonElement;
      expect(button.getAttribute('aria-label')).toBe('Supprimer la liste Maison');

      button.click();
      await settle();

      http.expectOne({ method: 'DELETE', url: '/api/v1/lists/maison' }).flush(null);
    });
  });

  it('uncovers the delete button on the right of a card, in both views, as the card slides left', () => {
    // These global rules are scoped to the app-lists tag, which the test root lacks.
    const scope = document.body.appendChild(document.createElement('app-lists'));
    scope.appendChild(element);
    try {
      const placement = () => {
        const item = element.querySelector('.list-item[data-list-id="courses"]') as HTMLElement;
        const card = item.querySelector('.list-card')!.getBoundingClientRect();
        const button = item.querySelector('.delete-list')!.getBoundingClientRect();
        return {
          right: Math.round(button.right - card.right),
          top: Math.round(button.top - card.top),
          bottom: Math.round(button.bottom - card.bottom),
          narrow: button.width < card.width / 2,
        };
      };
      const besideTheCard = { right: 0, top: 0, bottom: 0, narrow: true };
      expect(placement()).toEqual(besideTheCard);

      (element.querySelector('app-view-switch .grid') as HTMLButtonElement).click();
      fixture.detectChanges();
      http.expectOne('/api/v1/settings/lists').flush(listSettings({ defaultView: 'grid' }));
      fixture.detectChanges();

      expect(element.querySelector('.lists-content')?.classList).toContain('grid-view');
      expect(placement()).toEqual(besideTheCard);
    } finally {
      scope.remove();
    }
  });

  it('creates a list and opens it in its editor', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    (element.querySelector('.new-list-button') as HTMLButtonElement).click();
    const request = http.expectOne({ method: 'POST', url: '/api/v1/lists' });
    expect(request.request.body).toEqual({ name: 'Nouvelle liste', icon: 'cart', color: '#2ecb70' });
    request.flush(listDetail({ id: 'new-list' }));
    await settle();

    expect(navigate).toHaveBeenCalledWith(['/lists', 'new-list'], { queryParams: { edit: 1 } });
  });

  it('shows API failures in an error toast', async () => {
    component.toggleSetting('confirmDelete');
    http.expectOne('/api/v1/settings/lists').flush(null, { status: 500, statusText: 'Error' });
    await settle();
    fixture.detectChanges();

    expect(element.querySelector('app-toast')?.textContent).toContain('échoué');
  });
});
