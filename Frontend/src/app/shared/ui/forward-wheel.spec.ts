import { onTestFinished } from 'vitest';
import { forwardWheel } from './forward-wheel';

/**
 * A computer layout in miniature: a side bar (with a scrolling menu), a margin,
 * and the screen column with a header over a scrolling content.
 */
function layout() {
  const root = document.createElement('div');
  root.style.cssText = 'display: flex; width: 900px; height: 300px;';
  root.innerHTML = `
    <nav class="side" style="width: 150px; height: 300px;">
      <p class="label">Plano</p>
      <ul class="menu" style="height: 100px; overflow-y: auto; margin: 0;"><li style="height: 400px;">…</li></ul>
    </nav>
    <div class="margin" style="width: 150px;"></div>
    <section class="screen" style="display: flex; flex-direction: column; width: 400px; height: 300px;">
      <header class="header" style="height: 60px; flex: none;">Titre</header>
      <div class="content" style="flex: 1; min-height: 0; overflow-y: auto;"><div style="height: 2000px;"></div></div>
    </section>
    <div class="margin-right" style="width: 200px;"></div>`;
  document.body.append(root);
  onTestFinished(() => root.remove());
  const get = (selector: string) => root.querySelector(selector) as HTMLElement;
  return { root, get, screen: get('.screen'), content: get('.content') };
}

function wheel(target: HTMLElement, init: WheelEventInit & { clientY?: number } = {}): WheelEvent {
  const box = target.getBoundingClientRect();
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaY: 120,
    clientX: box.left + 5,
    clientY: box.top + 150,
    ...init,
  });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('forwardWheel', () => {
  it('scrolls the screen when the wheel turns over a margin', () => {
    const { get, screen, content } = layout();
    const event = wheel(get('.margin'));

    expect(forwardWheel(event, screen, document)).toBe(true);

    expect(content.scrollTop).toBe(120);
    // The page itself does not move as well.
    expect(event.defaultPrevented).toBe(true);
  });

  it('scrolls it back up, from the side bar outside its menu or the right margin', () => {
    const { get, screen, content } = layout();
    content.scrollTop = 500;

    forwardWheel(wheel(get('.label'), { deltaY: -100 }), screen, document);
    forwardWheel(wheel(get('.margin-right'), { deltaY: -100 }), screen, document);

    expect(content.scrollTop).toBe(300);
  });

  it('scrolls the main content when the pointer is level with the header', () => {
    const { get, screen, content } = layout();

    forwardWheel(wheel(get('.margin'), { clientY: get('.header').getBoundingClientRect().top + 10 }), screen, document);

    expect(content.scrollTop).toBe(120);
  });

  it('counts lines and pages as a Firefox wheel reports them', () => {
    const { get, screen, content } = layout();

    forwardWheel(wheel(get('.margin'), { deltaY: 3, deltaMode: 1 }), screen, document);
    expect(content.scrollTop).toBe(48);

    forwardWheel(wheel(get('.margin'), { deltaY: 1, deltaMode: 2 }), screen, document);
    expect(content.scrollTop).toBe(48 + content.clientHeight);
  });

  it('leaves the browser alone over the screen itself, a scrolling menu, or while zooming', () => {
    const { get, screen, content } = layout();
    const events = [
      wheel(get('.header')),
      wheel(content),
      wheel(get('.menu li')),
      wheel(get('.margin'), { ctrlKey: true }),
    ];

    expect(events.map((event) => forwardWheel(event, screen, document))).toEqual([false, false, false, false]);

    expect(content.scrollTop).toBe(0);
    expect(events.some((event) => event.defaultPrevented)).toBe(false);
  });

  it('does nothing when the screen has nothing to scroll', () => {
    const { get, screen, content } = layout();
    content.firstElementChild!.remove();
    const event = wheel(get('.margin'));

    expect(forwardWheel(event, screen, document)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(forwardWheel(wheel(get('.margin')), null, document)).toBe(false);
  });
});
