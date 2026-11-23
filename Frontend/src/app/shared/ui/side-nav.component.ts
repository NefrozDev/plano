import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { MAIN_NAV_ITEMS, injectUnreadIn, type MainSection } from './main-nav';
import { UserAvatarComponent } from './user-avatar.component';

/**
 * Side bar of the app on a computer: the same five sections as the phone's tab bar,
 * kept on every screen, and the settings at the bottom. Hidden below the desktop
 * breakpoint, where `app-bottom-nav` is used instead.
 */
@Component({
  selector: 'app-side-nav',
  imports: [RouterLink, TranslocoPipe, UserAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="brand" routerLink="/" [attr.aria-label]="'dashboard.home' | transloco">
      <!-- Own ids: the home page's logo is display:none here, and its gradient would not render. -->
      <svg viewBox="0 0 64 80" aria-hidden="true">
        <defs>
          <linearGradient id="side-brand-sheen" x1="14" y1="4" x2="46" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#fff" stop-opacity=".45" />
            <stop offset=".55" stop-color="#fff" stop-opacity="0" />
          </linearGradient>
          <clipPath id="side-brand-hole"><circle cx="39" cy="25" r="9.4" /></clipPath>
        </defs>
        <path fill="#325BE2" d="M14 29C14 13.5 24.3 4 38.2 4 51.7 4 60 13.4 60 26.1c0 14.2-9.8 23.5-24.6 23.5h-3.2L14 65.2V29Z" />
        <path fill="#6B2DEB" d="M14 29 32.2 49.6 14 65.2V29Z" />
        <path fill="url(#side-brand-sheen)" d="M14 29C14 13.5 24.3 4 38.2 4 51.7 4 60 13.4 60 26.1c0 14.2-9.8 23.5-24.6 23.5h-3.2L14 65.2V29Z" />
        <circle cx="39" cy="25" r="9.4" fill="#DCEAFF" />
        <circle cx="39" cy="25" r="9.4" fill="none" stroke="#1E2F8C" stroke-opacity=".35" stroke-width="1.6" transform="translate(.6 .9)" clip-path="url(#side-brand-hole)" />
        <circle cx="50" cy="12" r="3.2" fill="#fff" />
      </svg>
      <span aria-hidden="true">Plano</span>
    </a>
    <nav [attr.aria-label]="'nav.label' | transloco">
      @for (item of items; track item.id) {
        <a
          [routerLink]="item.link"
          [class.active]="active() === item.id"
          [attr.aria-current]="active() === item.id ? 'page' : null"
          [attr.aria-label]="unreadIn(item.id) ? ('nav.withNews' | transloco: { label: (item.label | transloco), count: unreadIn(item.id) }) : null"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="item.icon" /></svg>
          {{ item.label | transloco }}
          @if (unreadIn(item.id); as count) {
            <i class="badge" aria-hidden="true">{{ count }}</i>
          }
        </a>
      }
    </nav>
    @if (user(); as currentUser) {
      <a class="profile" routerLink="/settings" [class.active]="settingsOpen()" [attr.aria-current]="settingsOpen() ? 'page' : null">
        <app-user-avatar [user]="currentUser" [size]="36" aria-hidden="true" />
        <span>{{ 'settings.title' | transloco }}</span>
      </a>
    }
  `,
  styles: `
    :host { display: none; }
    /* The desktop breakpoint (styles.scss, --desktop). */
    @media (min-width: 900px) {
      :host { display: flex; height: 100dvh; min-height: 0; flex-direction: column; gap: 1.25rem; overflow-y: auto; padding: 1.5rem .9rem 1.1rem; border-right: 1px solid var(--color-border); background: white; }
    }
    a { display: flex; gap: .8rem; align-items: center; border-radius: .8rem; color: #272b32; text-decoration: none; }
    .brand { padding: .25rem .6rem; color: var(--color-text); font-size: 1.45rem; font-weight: 800; letter-spacing: -.05em; }
    .brand svg { width: 2.1rem; height: 2.6rem; overflow: visible; filter: drop-shadow(0 1.5px 1px rgb(30 35 120 / 35%)) drop-shadow(0 6px 8px rgb(50 91 226 / 28%)); }
    nav { display: grid; gap: .25rem; }
    nav a { position: relative; min-height: 2.9rem; padding: 0 .75rem; font-size: .92rem; font-weight: 600; }
    nav svg { width: 1.45rem; height: 1.45rem; flex: none; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }
    a:hover { background: #f0f3f9; }
    a.active { background: #e6efff; color: var(--color-primary); }
    a:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; }
    .badge { display: grid; margin-left: auto; min-width: 1.35rem; height: 1.35rem; padding: 0 .35rem; place-items: center; border-radius: 1rem; background: var(--color-danger); color: white; font-size: .7rem; font-style: normal; font-weight: 750; }
    .profile { margin-top: auto; min-height: 3.2rem; padding: .4rem .6rem; font-size: .9rem; font-weight: 600; }
  `,
})
export class SideNavComponent {
  /** The section of the open screen; null on a screen of none (the settings). */
  readonly active = input.required<MainSection | null>();
  readonly settingsOpen = input(false);
  readonly items = MAIN_NAV_ITEMS;
  readonly unreadIn = injectUnreadIn();
  readonly user = inject(AuthService).user;
}
