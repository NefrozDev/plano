import { ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { sectionOf } from './main-nav';
import { forwardWheel } from './forward-wheel';
import { SideNavComponent } from './side-nav.component';

/**
 * Shell of every signed-in screen (routed children of `app.routes.ts`, `agenda.routes.ts`,
 * `objectives.routes.ts`). On a phone the screen fills the window and draws its own tab
 * bar; from the desktop breakpoint on, a side bar stays on the left and the screen sits
 * in a column beside it, as wide as the screen asks (`--screen-width`, styles.scss).
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, SideNavComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="shell" (wheel)="onWheel($event)">
      <app-side-nav [active]="section()" [settingsOpen]="settingsOpen()" />
      <main class="shell-screen"><router-outlet /></main>
    </div>
  `,
  styles: `
    :host { display: block; }
    .shell { min-height: 100dvh; background: var(--color-surface); }
    .shell-screen { position: relative; display: flex; width: 100%; height: 100dvh; min-height: 0; flex-direction: column; overflow: hidden; background: #fff; }
    @media (min-width: 900px) {
      .shell { display: grid; grid-template-columns: 15rem minmax(0, 1fr); }
      .shell-screen { background: transparent; }
    }
  `,
})
export class AppShellComponent {
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  readonly section = computed(() => sectionOf(this.url()));
  readonly settingsOpen = computed(() => /^\/settings(?:[/?#]|$)/.test(this.url()));

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);

  /** Scrolling over the margins or the side bar scrolls the screen (forward-wheel.ts). */
  onWheel(event: WheelEvent): void {
    const screen = this.host.nativeElement.querySelector<HTMLElement>('.shell-screen > :not(router-outlet)');
    forwardWheel(event, screen, this.document);
  }
}
