import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { providePlanoTesting } from '../../testing/plano-testing';
import { HomePinButtonComponent, pinnedMessage } from './home-pin-button.component';
import { t } from '../../core/i18n/translate';

@Component({
  imports: [HomePinButtonComponent],
  template: '<app-home-pin-button [pinned]="pinned()" (toggled)="choices.push($event)" />',
})
class Host {
  readonly pinned = signal(false);
  readonly choices: boolean[] = [];
}

describe('HomePinButtonComponent', () => {
  function render() {
    TestBed.configureTestingModule({ providers: providePlanoTesting() });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const button = () => (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
    return { fixture, host: fixture.componentInstance, button };
  }

  it('offers to pin, named for screen readers and as a tooltip', () => {
    const { button } = render();

    expect(button().getAttribute('aria-label')).toBe('Épingler sur l’accueil');
    expect(button().title).toBe('Épingler sur l’accueil');
    expect(button().getAttribute('aria-pressed')).toBe('false');
    expect(button().classList).not.toContain('active');
    expect(button().type).toBe('button');
  });

  it('shows a pinned state, filled, offering to remove it', () => {
    const { fixture, host, button } = render();

    host.pinned.set(true);
    fixture.detectChanges();

    expect(button().getAttribute('aria-label')).toBe('Retirer de l’accueil');
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(button().classList).toContain('active');
  });

  it('asks for the opposite choice and leaves saving to the parent', () => {
    const { fixture, host, button } = render();

    button().click();
    expect(host.choices).toEqual([true]);
    // Not pressed until the parent says it is saved.
    fixture.detectChanges();
    expect(button().getAttribute('aria-pressed')).toBe('false');

    host.pinned.set(true);
    fixture.detectChanges();
    button().click();
    expect(host.choices).toEqual([true, false]);
  });

  it('is at least 24px wide and tall (WCAG 2.5.8)', () => {
    const { button } = render();
    const box = button().getBoundingClientRect();

    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
  });

  it('confirms with words that agree with a list or an objective', () => {
    render();

    expect([true, false].map((pinned) => t(pinnedMessage('list', pinned)))).toEqual([
      'Liste épinglée sur l’accueil',
      'Liste retirée de l’accueil',
    ]);
    expect([true, false].map((pinned) => t(pinnedMessage('objective', pinned)))).toEqual([
      'Objectif épinglé sur l’accueil',
      'Objectif retiré de l’accueil',
    ]);
  });
});
