import { Injector, createEnvironmentInjector, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATCH_MEDIA, mediaQuery } from './media-query';

/** A media query list whose answer the spec changes. */
function fakeList(matches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  return {
    matches,
    addEventListener: vi.fn((_: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)),
    change(next: boolean) {
      listeners.forEach((listener) => listener({ matches: next } as MediaQueryListEvent));
    },
    listeners,
  };
}

describe('mediaQuery', () => {
  it('starts from what the window matches and follows its changes', () => {
    const list = fakeList(false);
    const matchMedia = vi.fn(() => list as unknown as MediaQueryList);
    TestBed.configureTestingModule({ providers: [{ provide: MATCH_MEDIA, useValue: matchMedia }] });

    const wide = TestBed.runInInjectionContext(() => mediaQuery('(min-width: 1200px)'));

    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(min-width: 1200px)');
    expect(wide()).toBe(false);
    list.change(true);
    expect(wide()).toBe(true);
    list.change(false);
    expect(wide()).toBe(false);
  });

  it('stops listening when its caller goes', () => {
    const list = fakeList(true);
    TestBed.configureTestingModule({ providers: [{ provide: MATCH_MEDIA, useValue: () => list }] });
    const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));

    const wide = runInInjectionContext(scope, () => mediaQuery('(min-width: 1200px)'));
    expect(wide()).toBe(true);
    expect(list.listeners.size).toBe(1);

    scope.destroy();

    expect(list.removeEventListener).toHaveBeenCalledTimes(1);
    expect(list.listeners.size).toBe(0);
  });

  it('asks the real window by default', () => {
    const wide = TestBed.runInInjectionContext(() => mediaQuery('(min-width: 1px)'));

    expect(wide()).toBe(true);
    expect(TestBed.inject(Injector).get(MATCH_MEDIA)('(max-width: 1px)').matches).toBe(false);
  });
});
