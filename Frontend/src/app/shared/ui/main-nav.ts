import { inject } from '@angular/core';
import type { NotificationArea } from '@plano/common';
import { NotificationsStore } from '../../core/notifications/notifications.store';

export type MainSection = 'home' | 'agenda' | 'lists' | 'objectives' | 'social';

/** `label` is a translation key. */
export type MainNavItem = { id: MainSection; label: string; link: string; icon: string };

/*
 * Every tab is drawn with the same stroke: text glyphs (⌂, ☷, ◎) took their weight
 * from the font, so the house looked thinner than the drawn calendar.
 */
const HOME_ICON = 'M4 11 12 4l8 7M6.5 9.2V20h4v-5h3v5h4V9.2';

const LISTS_ICON = 'M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01';

const OBJECTIVES_ICON = 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM12 12h.01';

const CALENDAR_ICON = 'M5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5ZM4 10h16M8 3v4M16 3v4M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 16.5h.01M12 16.5h.01';

const PEOPLE_ICON = 'M9 4.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4ZM3 19v-1.5C3 14.7 5.2 13 9 13s6 1.7 6 4.5V19ZM17 6.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8ZM17.5 13.2c2.4.2 3.5 1.6 3.5 3.8v2h-3';

/** The five sections, in the order of the phone's tab bar and the computer's side bar. */
export const MAIN_NAV_ITEMS: readonly MainNavItem[] = [
  { id: 'home', label: 'nav.home', icon: HOME_ICON, link: '/' },
  { id: 'agenda', label: 'nav.agenda', icon: CALENDAR_ICON, link: '/agenda' },
  { id: 'lists', label: 'nav.lists', icon: LISTS_ICON, link: '/lists' },
  { id: 'objectives', label: 'nav.objectives', icon: OBJECTIVES_ICON, link: '/objectives' },
  { id: 'social', label: 'nav.social', icon: PEOPLE_ICON, link: '/social' },
];

/** Notifications counted on each tab; the home page has the bell instead. */
const AREA_OF: Readonly<Record<Exclude<MainSection, 'home'>, NotificationArea>> = {
  agenda: 'agenda',
  lists: 'lists',
  objectives: 'objectives',
  social: 'friends',
};

/**
 * The section a URL belongs to, for the side bar that stays on every screen; null for
 * the settings, which belong to none. The group pages are reached from the Social tab.
 */
export function sectionOf(url: string): MainSection | null {
  const first = url.split(/[?#]/, 1)[0].split('/').find(Boolean) ?? '';
  switch (first) {
    case '':
      return 'home';
    case 'agenda':
    case 'lists':
    case 'objectives':
    case 'social':
      return first;
    case 'groups':
      return 'social';
    default:
      return null;
  }
}

/** Unread notifications about a section, shown on its tab; the home page has the bell instead. Call in an injection context. */
export function injectUnreadIn(): (section: MainSection) => number {
  const notifications = inject(NotificationsStore);
  return (section) => (section === 'home' ? 0 : notifications.unread()[AREA_OF[section]]);
}
