import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * The one way to show a list or an objective on the user's home page: a house
 * in the header of its page, filled while it is there. Pinning is the user's
 * own choice, never shared. The parent saves it and confirms with a toast
 * (`pinnedMessage()`), as the home page is out of sight.
 */
@Component({
  selector: 'app-home-pin-button',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      class="home-pin"
      type="button"
      [class.active]="pinned()"
      [attr.aria-pressed]="pinned()"
      [attr.aria-label]="label() | transloco"
      [title]="label() | transloco"
      (click)="toggled.emit(!pinned())"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 11 8-7 8 7v9H4Z" /><path d="M10 20v-5h4v5" /></svg>
    </button>
  `,
  styles: `
    :host { display: inline-grid; }
    .home-pin { display: grid; width: 2.5rem; height: 2.5rem; padding: .5rem; place-items: center; border: 0; border-radius: .6rem; background: transparent; color: #253047; cursor: pointer; }
    .home-pin:hover { background: #f0f2f7; }
    .home-pin.active { color: var(--color-primary); }
    svg { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }
    .active svg { fill: color-mix(in srgb, var(--color-primary) 18%, transparent); }
  `,
})
export class HomePinButtonComponent {
  readonly pinned = input.required<boolean>();
  /** The new choice: true to show it on the home page. */
  readonly toggled = output<boolean>();

  readonly label = computed(() => (this.pinned() ? 'homePin.unpin' : 'homePin.pin'));
}

/** The toast key confirming a choice, for a list or an objective (their words agree with them). */
export function pinnedMessage(kind: 'list' | 'objective', pinned: boolean): string {
  const target = kind === 'list' ? 'List' : 'Objective';
  return pinned ? `homePin.pinned${target}` : `homePin.unpinned${target}`;
}
