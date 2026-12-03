/** Pixels per line and page when a mouse wheel counts in lines or pages (Firefox). */
const LINE_HEIGHT = 16;

/**
 * On a computer the screen is a column between empty margins and the side bar.
 * Scrolling over them moves nothing by itself, as the screen scrolls inside its
 * own container: this sends the wheel to the container under the column's
 * centre, at the pointer's height. Returns whether it scrolled something.
 *
 * Wheels over the column itself, or over something of the side bar that
 * scrolls, are left to the browser.
 */
export function forwardWheel(event: WheelEvent, screen: HTMLElement | null, document: Document): boolean {
  const target = event.target as Element | null;
  if (!screen || !target || screen.contains(target) || event.ctrlKey) return false;
  if (scrollableAncestor(target, null)) return false;

  const box = screen.getBoundingClientRect();
  const y = Math.min(Math.max(event.clientY, box.top), box.bottom - 1);
  const under = document.elementFromPoint(box.left + box.width / 2, y);
  const container =
    (under && screen.contains(under) ? scrollableAncestor(under, screen) : null) ??
    largestScrollable(screen);
  if (!container) return false;

  const unit = event.deltaMode === 1 ? LINE_HEIGHT : event.deltaMode === 2 ? container.clientHeight : 1;
  container.scrollBy({ top: event.deltaY * unit });
  event.preventDefault();
  return true;
}

function scrolls(element: Element): element is HTMLElement {
  const { overflowY } = getComputedStyle(element);
  return (overflowY === 'auto' || overflowY === 'scroll') && element.scrollHeight > element.clientHeight;
}

/** The nearest element that scrolls, up to `limit` (included); null at the document. */
function scrollableAncestor(element: Element, limit: Element | null): HTMLElement | null {
  const root = element.ownerDocument.documentElement;
  for (let current: Element | null = element; current && current !== root; current = current.parentElement) {
    if (scrolls(current)) return current;
    if (current === limit) break;
  }
  return null;
}

/** When the centre holds nothing that scrolls (a header), the screen's main scrolling area. */
function largestScrollable(screen: HTMLElement): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const element of [screen, ...Array.from(screen.querySelectorAll('*'))]) {
    if (scrolls(element) && (!best || element.clientHeight > best.clientHeight)) best = element;
  }
  return best;
}
