import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { page } from 'vitest/browser';
import { providePlanoTesting } from '../../testing/plano-testing';
import { AppShellComponent } from './app-shell.component';

@Component({ selector: 'app-screen-stub', template: '<h1>Écran</h1>' })
class ScreenStub {}

@Component({
  selector: 'app-scrolling-stub',
  template: '<div class="stub-content" style="height: 200px; overflow-y: auto"><div style="height: 2000px"></div></div>',
})
class ScrollingStub {}

describe('AppShellComponent', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: providePlanoTesting([
        {
          path: '',
          component: AppShellComponent,
          children: [
            ...['', 'lists/:id', 'groups/:id', 'settings'].map((path) => ({ path, component: ScreenStub })),
            { path: 'scrolling', component: ScrollingStub },
          ],
        },
      ]),
    });
    harness = await RouterTestingHarness.create();
  });

  const element = () => harness.routeNativeElement!.closest('app-shell') as HTMLElement;
  const activeSection = () =>
    element().querySelector('app-side-nav nav a[aria-current="page"]')?.getAttribute('href') ?? null;

  it('draws the routed screen in its main region, beside the side bar', async () => {
    await harness.navigateByUrl('/lists/list-1');

    expect(element().querySelector('main.shell-screen > app-screen-stub')).not.toBeNull();
    expect(element().querySelectorAll('main')).toHaveLength(1);
    expect(element().querySelector('app-side-nav')?.nextElementSibling?.tagName).toBe('MAIN');
  });

  it('marks the section of the open screen in the side bar, following navigation', async () => {
    await harness.navigateByUrl('/lists/list-1');
    expect(activeSection()).toBe('/lists');

    await harness.navigateByUrl('/groups/group-1');
    // The group pages belong to the Social tab.
    expect(activeSection()).toBe('/social');

    await harness.navigateByUrl('/settings');
    expect(activeSection()).toBeNull();
  });

  it('puts the side bar beside the screen on a computer only', async () => {
    await harness.navigateByUrl('/');
    const shell = element().querySelector<HTMLElement>('.shell')!;
    const sideBar = element().querySelector<HTMLElement>('app-side-nav')!;
    const { innerWidth, innerHeight } = window;
    try {
      await page.viewport(1200, 800);
      expect(getComputedStyle(shell).display).toBe('grid');
      expect(getComputedStyle(sideBar).display).toBe('flex');

      await page.viewport(600, 800);
      expect(getComputedStyle(shell).display).toBe('block');
      expect(getComputedStyle(sideBar).display).toBe('none');
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  it('scrolls the screen when the wheel turns over the side bar', async () => {
    await harness.navigateByUrl('/scrolling');
    const content = element().querySelector('.stub-content') as HTMLElement;
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 90 });

    element().querySelector('app-side-nav')!.dispatchEvent(event);

    expect(content.scrollTop).toBe(90);
    expect(event.defaultPrevented).toBe(true);
  });
});
