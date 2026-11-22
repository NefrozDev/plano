import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { providePlanoTesting } from '../../testing/plano-testing';
import { MAIN_NAV_ITEMS, injectUnreadIn, sectionOf } from './main-nav';

describe('main navigation', () => {
  it('lists the five sections in the tab bar order', () => {
    expect(MAIN_NAV_ITEMS.map((item) => [item.id, item.link])).toEqual([
      ['home', '/'],
      ['agenda', '/agenda'],
      ['lists', '/lists'],
      ['objectives', '/objectives'],
      ['social', '/social'],
    ]);
  });

  it('finds the section of any screen from its URL', () => {
    expect(sectionOf('/')).toBe('home');
    expect(sectionOf('/?signIn=done')).toBe('home');
    expect(sectionOf('/agenda/events/abc/edit')).toBe('agenda');
    expect(sectionOf('/lists/list-1#entry')).toBe('lists');
    expect(sectionOf('/objectives/obj-1/stats')).toBe('objectives');
    expect(sectionOf('/social?tab=groups')).toBe('social');
    // The group pages are reached from the Social tab.
    expect(sectionOf('/groups/group-1')).toBe('social');
  });

  it('gives no section to the screens outside the five', () => {
    expect(sectionOf('/settings')).toBeNull();
    expect(sectionOf('/terms')).toBeNull();
    // A prefix is not enough: only whole segments count.
    expect(sectionOf('/listsx')).toBeNull();
  });

  it('counts the unread notifications of each area, never on the home tab', async () => {
    TestBed.configureTestingModule({ providers: providePlanoTesting() });
    const unreadIn = TestBed.runInInjectionContext(() => injectUnreadIn());
    const loading = TestBed.inject(NotificationsStore).load();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/notifications')
      .flush({ items: [], unread: { friends: 4, lists: 2, objectives: 3, agenda: 1 } });
    await loading;

    // Friend news are counted on the Social tab.
    expect(MAIN_NAV_ITEMS.map((item) => unreadIn(item.id))).toEqual([0, 1, 2, 3, 4]);
  });
});
