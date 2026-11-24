import { By } from '@angular/platform-browser';
import { ToastComponent } from '../../shared/ui/toast.component';
import type { MockInstance } from 'vitest';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { BlockedUser, Friend, FriendRequests, NotificationsResponse, PublicUser, UserSearchResult } from '@plano/common';
import { BlocksStore } from '../../core/friends/blocks.store';
import { FriendNotificationsService } from '../../core/friends/friend-notifications.service';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { emptyNotifications, providePlanoTesting, settle } from '../../testing/plano-testing';
import { notification } from '../../testing/notifications-fixtures';
import { FriendsPanelComponent } from './friends-panel.component';

const person = (id: string, firstName: string): PublicUser => ({
  id,
  firstName,
  lastName: 'Test',
  username: firstName.toLowerCase(),
  avatarVersion: null,
});
const bob = person('user-bob', 'Bob');
const cyd = person('user-cyd', 'Cyd');
const dan = person('user-dan', 'Dan');
const friendOf = (user: PublicUser): Friend => ({ ...user, since: '2026-10-01T00:00:00.000Z' });
const eve = person('user-eve', 'Eve');
const blockedOf = (user: PublicUser): BlockedUser => ({ ...user, blockedAt: '2026-10-12T00:00:00.000Z' });

/** The blocks store, whose requests its own spec covers: here, what the panel asks of it. */
function fakeBlocks() {
  return {
    blocked: signal<readonly BlockedUser[]>([]),
    load: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    block: vi.fn<(user: PublicUser) => Promise<BlockedUser>>((user) => Promise.resolve(blockedOf(user))),
    unblock: vi.fn<(user: PublicUser) => Promise<void>>().mockResolvedValue(undefined),
  };
}

describe('FriendsPanelComponent', () => {
  let fixture: ComponentFixture<FriendsPanelComponent>;
  let component: FriendsPanelComponent;
  let element: HTMLElement;
  let http: HttpTestingController;
  let confirm: MockInstance<ConfirmService['ask']>;
  let blocks: ReturnType<typeof fakeBlocks>;

  const requests: FriendRequests = {
    incoming: [{ id: 'request-cyd', user: cyd, createdAt: '2026-10-10T00:00:00.000Z' }],
    outgoing: [{ id: 'request-dan', user: dan, createdAt: '2026-10-11T00:00:00.000Z' }],
  };

  /** Answers the friends and requests reloads every load and action ends with. */
  function flushLists(friends: Friend[] = [friendOf(bob)], pending: FriendRequests = requests): void {
    http.expectOne('/api/v1/friends').flush(friends);
    http.expectOne('/api/v1/friends/requests').flush(pending);
  }

  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  const texts = (selector: string) =>
    Array.from(element.querySelectorAll(selector)).map((node) => node.textContent?.trim().replace(/\s+/g, ' '));
  const button = (row: string, label: string) =>
    Array.from(element.querySelectorAll<HTMLElement>('.person'))
      .find((node) => node.textContent?.includes(row))
      ?.querySelector<HTMLButtonElement>(`.actions button:nth-child(${label === 'second' ? 2 : 1})`) as HTMLButtonElement;

  /** Types a query and lets the search debounce elapse. */
  async function search(query: string): Promise<void> {
    const input = element.querySelector('app-search-field input') as HTMLInputElement;
    input.value = query;
    input.dispatchEvent(new Event('input'));
    // toObservable emits from an effect, which change detection runs, as the app does after an input.
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 350));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    blocks = fakeBlocks();
    TestBed.configureTestingModule({
      imports: [FriendsPanelComponent],
      providers: [...providePlanoTesting(), { provide: BlocksStore, useValue: blocks }],
    });
    http = TestBed.inject(HttpTestingController);
    confirm = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
    fixture = TestBed.createComponent(FriendsPanelComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    flushLists();
    await render();
  });

  afterEach(() => http.verify());

  it('lists received requests, sent requests and friends', () => {
    expect(texts('h3')).toEqual(['Demandes reçues', 'Demandes envoyées', 'Mes amis (1)']);
    expect(texts('.person .identity')).toEqual(['Cyd Test@cyd', 'Dan Test@dan', 'Bob Test@bob']);
    expect(texts('.person .actions')).toEqual(['Accepter Refuser', 'Annuler', 'Retirer']);
    expect(element.querySelector('.results')).toBeNull();
  });

  describe('friend news', () => {
    it('reads the friend notifications while it shows, new ones included', async () => {
      const store = TestBed.inject(NotificationsStore);
      const unread = (friends: number): NotificationsResponse => ({
        items: [],
        unread: { friends, lists: 1, objectives: 0, agenda: 0 },
      });
      const loading = store.load();
      http.expectOne('/api/v1/notifications').flush(unread(2));
      await loading;
      fixture.detectChanges();

      const read = http.expectOne({ method: 'POST', url: '/api/v1/notifications/read' });
      expect(read.request.body).toEqual({ area: 'friends' });
      read.flush(null);
      expect(store.unread()).toEqual({ friends: 0, lists: 1, objectives: 0, agenda: 0 });

      // One more arrives while the panel is open: read too.
      const again = store.load();
      http.expectOne('/api/v1/notifications').flush(unread(1));
      await again;
      fixture.detectChanges();
      http.expectOne({ method: 'POST', url: '/api/v1/notifications/read' }).flush(null);
      expect(store.unread().friends).toBe(0);
    });

    it('puts the yellow dot on who asked or accepted, and keeps it once read', async () => {
      const store = TestBed.inject(NotificationsStore);
      const loading = store.load();
      http.expectOne('/api/v1/notifications').flush({
        items: [
          notification({ id: 'a', area: 'friends', kind: 'friend.requested', targetId: cyd.id, itemIds: [], title: '' }),
          notification({ id: 'b', area: 'friends', kind: 'friend.accepted', targetId: bob.id, itemIds: [], title: '' }),
        ],
        unread: { ...emptyNotifications().unread, friends: 2 },
      });
      await loading;
      fixture.detectChanges();
      http.expectOne({ method: 'POST', url: '/api/v1/notifications/read' }).flush(null);
      await render();

      const marked = Array.from(element.querySelectorAll('.person'))
        .filter((row) => row.querySelector('.face app-news-dot'))
        .map((row) => row.querySelector('.identity strong')?.textContent);
      // Dan's request was sent by the user: nothing new about him.
      expect(marked).toEqual(['Cyd Test', 'Bob Test']);
      expect(store.unread().friends).toBe(0);
    });

    it('reloads both lists when a friend event arrives', async () => {
      const notifications = TestBed.inject(FriendNotificationsService);
      // Signed out in this spec: emit the event the service relays.
      (notifications as unknown as { changesSubject: { next(): void } }).changesSubject.next();

      flushLists([friendOf(bob), friendOf(cyd)], { incoming: [], outgoing: [] });
      await render();

      expect(texts('.person strong')).toContain('Cyd Test');
      http.expectNone('/api/v1/notifications/read');
    });
  });

  it('accepts a received request, then reloads both lists', async () => {
    button('Cyd', 'first').click();
    await settle();
    const accept = http.expectOne('/api/v1/friends/requests/request-cyd/accept');
    expect(accept.request.method).toBe('POST');
    accept.flush(friendOf(cyd));
    await settle();
    flushLists([friendOf(bob), friendOf(cyd)], { incoming: [], outgoing: requests.outgoing });
    await render();

    expect(texts('h3')).toEqual(['Demandes envoyées', 'Mes amis (2)']);
    expect(component.busy()).toBe('');
  });

  it('declines a received request and cancels a sent one', async () => {
    button('Cyd', 'second').click();
    await settle();
    http.expectOne({ method: 'DELETE', url: '/api/v1/friends/requests/request-cyd' }).flush(null);
    await settle();
    flushLists([friendOf(bob)], { incoming: [], outgoing: requests.outgoing });
    await render();

    button('Dan', 'first').click();
    await settle();
    http.expectOne({ method: 'DELETE', url: '/api/v1/friends/requests/request-dan' }).flush(null);
    await settle();
    flushLists([friendOf(bob)], { incoming: [], outgoing: [] });
    await render();

    expect(texts('h3')).toEqual(['Mes amis (1)']);
  });

  it('removes a friend only once confirmed', async () => {
    confirm.mockResolvedValueOnce(false);
    button('Bob', 'first').click();
    await settle();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ heading: 'Retirer cet ami ?', message: expect.stringContaining('Bob Test') as string, tone: 'danger' }),
    );
    http.expectNone('/api/v1/friends/user-bob');

    button('Bob', 'first').click();
    await settle();
    http.expectOne({ method: 'DELETE', url: '/api/v1/friends/user-bob' }).flush(null);
    await settle();
    flushLists([], requests);
    await render();

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(element.querySelector('.empty')?.textContent).toContain('Pas encore d’amis');
  });

  describe('blocking', () => {
    /** The block button of the row naming `name`, found by its label. */
    const blockButton = (name: string) =>
      element.querySelector<HTMLButtonElement>(`button[aria-label="Bloquer ${name}"]`) as HTMLButtonElement;
    const toasts = () => texts('app-toast');

    it('loads blocked people with friends and requests, and lists them last only when there are some', () => {
      expect(blocks.load).toHaveBeenCalledTimes(1);
      expect(element.querySelector('.blocked')).toBeNull();

      blocks.blocked.set([blockedOf(eve)]);
      fixture.detectChanges();

      expect(texts('h3').at(-1)).toBe('Personnes bloquées (1)');
      expect(texts('.blocked .person .identity')).toEqual(['Eve Test@eve']);
      const unblock = element.querySelector('.blocked .actions button') as HTMLButtonElement;
      expect(unblock.textContent?.trim()).toBe('Débloquer');
      expect(unblock.getAttribute('aria-label')).toBe('Débloquer Eve Test');
    });

    it('offers to block on received requests and friends, not on sent requests', () => {
      expect(blockButton('Cyd Test')).not.toBeNull();
      expect(blockButton('Bob Test')).not.toBeNull();
      expect(blockButton('Dan Test')).toBeNull();
      expect(blockButton('Bob Test').title).toBe('Bloquer Bob Test');
    });

    it('blocks a friend only once confirmed, then says so and reloads', async () => {
      confirm.mockResolvedValueOnce(false);
      blockButton('Bob Test').click();
      await settle();
      expect(confirm).toHaveBeenCalledExactlyOnceWith({
        heading: 'Bloquer Bob Test ?',
        message: expect.stringContaining('Elle n’en sera pas avertie.') as string,
        confirmLabel: 'Bloquer',
        tone: 'danger',
      });
      expect(blocks.block).not.toHaveBeenCalled();

      blockButton('Bob Test').click();
      await settle();
      expect(blocks.block).toHaveBeenCalledExactlyOnceWith(friendOf(bob));
      flushLists([], requests);
      await render();

      expect(blocks.load).toHaveBeenCalledTimes(2);
      expect(toasts()).toContain('Vous avez bloqué Bob Test.');
      expect(component.busy()).toBe('');
      expect(component.error()).toBe('');
    });

    it('blocks someone who asked, from their request', async () => {
      blockButton('Cyd Test').click();
      await settle();
      expect(blocks.block).toHaveBeenCalledExactlyOnceWith(cyd);
      flushLists([friendOf(bob)], { incoming: [], outgoing: requests.outgoing });
      await render();

      expect(texts('h3')).toEqual(['Demandes envoyées', 'Mes amis (1)']);
    });

    it('reports a refused block without reloading or saying it was done', async () => {
      blocks.block.mockRejectedValueOnce(new Error('refused'));

      await component.block(bob);
      fixture.detectChanges();

      expect(blocks.load).toHaveBeenCalledTimes(1);
      expect(component.notice()).toBe('');
      expect(toasts()).toContain('L’action a échoué. Réessayez.');
    });

    it('unblocks without asking, then says so and reloads', async () => {
      blocks.blocked.set([blockedOf(eve)]);
      fixture.detectChanges();

      (element.querySelector('.blocked .actions button') as HTMLButtonElement).click();
      await settle();
      expect(blocks.unblock).toHaveBeenCalledExactlyOnceWith(blockedOf(eve));
      expect(confirm).not.toHaveBeenCalled();
      flushLists();
      await render();

      expect(blocks.load).toHaveBeenCalledTimes(2);
      expect(toasts()).toContain('Vous avez débloqué Eve Test.');
    });

    it('runs one block at a time', async () => {
      const first = component.block(bob);
      const second = component.block(cyd);
      await second;
      await settle();
      flushLists();
      await first;

      expect(blocks.block).toHaveBeenCalledExactlyOnceWith(bob);
    });
  });

  describe('search', () => {
    const results: UserSearchResult[] = [
      { ...person('user-eve', 'Eve'), relation: 'none' },
      { ...cyd, relation: 'incoming' },
      { ...dan, relation: 'outgoing' },
      { ...bob, relation: 'friend' },
    ];

    function answer(query: string, found: UserSearchResult[]): TestRequest {
      const request = http.expectOne((candidate) => candidate.url === '/api/v1/friends/search');
      expect(request.request.params.get('q')).toBe(query);
      request.flush(found);
      return request;
    }

    it('searches from two characters, after a pause, with one action per relation', async () => {
      await search('e');
      http.expectNone((candidate) => candidate.url === '/api/v1/friends/search');

      await search(' ev ');
      answer('ev', results);
      fixture.detectChanges();

      const rows = Array.from(element.querySelectorAll('.results .person'));
      expect(rows.map((row) => row.querySelector('.actions')?.textContent?.trim())).toEqual([
        'Ajouter',
        'Accepter',
        'Demande envoyée',
        'Ami',
      ]);
      // Whatever the relation, anyone found can be blocked.
      expect(rows.map((row) => row.querySelector('.actions .icon')?.getAttribute('aria-label'))).toEqual([
        'Bloquer Eve Test',
        'Bloquer Cyd Test',
        'Bloquer Dan Test',
        'Bloquer Bob Test',
      ]);
    });

    it('drops a blocked person from the results', async () => {
      await search('ev');
      answer('ev', results);
      fixture.detectChanges();

      (element.querySelector('.results .person .icon') as HTMLButtonElement).click();
      await settle();
      expect(blocks.block).toHaveBeenCalledExactlyOnceWith(results[0]);
      flushLists();
      await render();

      expect(texts('.results .person strong')).toEqual(['Cyd Test', 'Dan Test', 'Bob Test']);
    });

    it('sends a request and shows it as sent', async () => {
      await search('ev');
      answer('ev', results);
      fixture.detectChanges();

      (element.querySelector('.results .action') as HTMLButtonElement).click();
      await settle();
      const send = http.expectOne({ method: 'POST', url: '/api/v1/friends/requests' });
      expect(send.request.body).toEqual({ userId: 'user-eve' });
      send.flush({ status: 'pending' });
      await settle();
      flushLists();
      await render();

      expect(element.querySelector('.results .person .actions')?.textContent?.trim()).toBe('Demande envoyée');
    });

    it('shows someone who had already asked as a friend at once', async () => {
      await search('ev');
      answer('ev', results);
      fixture.detectChanges();

      const adding = component.add(results[0]);
      await settle();
      http.expectOne({ method: 'POST', url: '/api/v1/friends/requests' }).flush({ status: 'accepted' });
      await settle();
      flushLists();
      await adding;
      fixture.detectChanges();

      expect(element.querySelector('.results .person .actions')?.textContent?.trim()).toBe('Ami');
    });

    it('says when nobody matches, and when the search fails', async () => {
      await search('zz');
      answer('zz', []);
      fixture.detectChanges();
      expect(element.querySelector('.results .empty')?.textContent).toContain('Aucun utilisateur trouvé.');

      const field = element.querySelector('app-search-field') as HTMLElement;
      const top = field.getBoundingClientRect().top;
      await search('zzz');
      http
        .expectOne((candidate) => candidate.url === '/api/v1/friends/search')
        .flush({ message: 'Trop de requêtes' }, { status: 429, statusText: 'Too Many Requests' });
      fixture.detectChanges();
      expect(element.querySelector('app-toast')?.textContent).toContain('La recherche a échoué');
      // Shown in a toast over the screen: the search field has not moved.
      expect(field.getBoundingClientRect().top).toBe(top);
      expect(element.querySelector('.field-error')).toBeNull();
    });

    it('lets the search error go once its toast is dismissed', async () => {
      await search('zzz');
      http
        .expectOne((candidate) => candidate.url === '/api/v1/friends/search')
        .flush({ message: 'Erreur' }, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      fixture.debugElement.query(By.directive(ToastComponent)).componentInstance.dismissed.emit();
      fixture.detectChanges();

      expect(component.error()).toBe('');
      expect(element.querySelector('app-toast')?.textContent?.trim()).toBe('');
    });
  });

  it('reports failed loads and actions, and runs one action at a time', async () => {
    const accepting = component.accept(cyd);
    void component.decline(cyd);
    await settle();
    http
      .expectOne('/api/v1/friends/requests/request-cyd/accept')
      .flush({ message: 'Erreur' }, { status: 500, statusText: 'Server Error' });
    await accepting;
    fixture.detectChanges();

    // The decline was ignored while the accept ran.
    http.expectNone('/api/v1/friends/requests/request-cyd');
    expect(element.querySelector('app-toast')?.textContent).toContain('L’action a échoué');

    // Unknown requests are ignored without a call.
    await component.accept(bob);
    await component.cancel(bob);
    http.expectNone((candidate) => candidate.url.includes('/requests/'));
  });

  it('reports lists that cannot be loaded', async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(FriendsPanelComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne('/api/v1/friends').flush({ message: 'Erreur' }, { status: 500, statusText: 'Server Error' });
    http.expectOne('/api/v1/friends/requests').flush({ incoming: [], outgoing: [] });
    await render();

    expect(element.querySelector('app-toast')?.textContent).toContain('Impossible de charger vos amis.');
  });
});
