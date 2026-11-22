import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { MAIN_NAV_ITEMS, injectUnreadIn, type MainSection } from './main-nav';

export type { MainSection } from './main-nav';

/**
 * Tab bar of the top-level screens on a phone. From the desktop breakpoint on, the
 * shell's side bar (`app-side-nav`) takes its place on every screen.
 */
@Component({
  selector: 'app-bottom-nav',
  imports: [RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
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
  `,
  styles: `
    :host { position: absolute; z-index: 10; right: 0; bottom: 0; left: 0; }
    /* Same breakpoint as the shell's side bar (styles.scss, --desktop). */
    @media (min-width: 900px) { :host { display: none; } }
    nav { display: grid; grid-template-columns: repeat(5, 1fr); padding: .35rem 0 calc(.25rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--color-border); background: white; }
    a { position: relative; display: grid; gap: .1rem; min-height: 3.6rem; place-items: center; color: #272b32; font-size: .67rem; text-decoration: none; }
    svg { width: 1.6rem; height: 1.7rem; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }
    .active { color: var(--color-primary); }
    .badge { position: absolute; top: .1rem; left: calc(50% + .45rem); display: grid; min-width: 1rem; height: 1rem; padding: 0 .2rem; place-items: center; border-radius: 1rem; background: var(--color-danger); color: white; font-size: .6rem; font-style: normal; font-weight: 750; }
  `,
})
export class BottomNavComponent {
  readonly active = input.required<MainSection>();
  readonly items = MAIN_NAV_ITEMS;
  readonly unreadIn = injectUnreadIn();
}
