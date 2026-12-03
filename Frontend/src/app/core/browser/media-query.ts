import { DOCUMENT, DestroyRef, InjectionToken, Signal, inject, signal } from '@angular/core';

/** `window.matchMedia`, injected so specs can say what the window matches. */
export const MATCH_MEDIA = new InjectionToken<(query: string) => MediaQueryList>('MATCH_MEDIA', {
  providedIn: 'root',
  factory: () => {
    const view = inject(DOCUMENT).defaultView;
    return (query) => view!.matchMedia(query);
  },
});

/**
 * Whether the window matches a media query, following resizes and zoom. Call
 * it in an injection context: the listener goes with the caller.
 */
export function mediaQuery(query: string): Signal<boolean> {
  const list = inject(MATCH_MEDIA)(query);
  const matches = signal(list.matches);
  const update = (event: MediaQueryListEvent) => matches.set(event.matches);
  list.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => list.removeEventListener('change', update));
  return matches.asReadonly();
}
