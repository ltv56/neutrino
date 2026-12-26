import { mountPage, renderPage, type PagePreview } from '@/components/pdf/pagePreview';
import { anchorRects } from '@/lib/highlightGeometry';
import { fitZoom, popupSize } from '@/lib/quoteView';
import type { HighlightPosition } from '@/types';

export interface PreviewTarget {
  highlightId: string;
  documentId: string;
  page: number;
  title: string;
  position: HighlightPosition;
}

const RIGHT_NUDGE = 80;
const HIDE_DELAY_MS = 150;

// Lazy: only for cards that scroll into view, and only once the main thread is idle
export function whenSeen(card: HTMLElement, run: () => void): () => void {
  let idle: number | undefined;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    idle = window.requestIdleCallback(run, { timeout: 2000 });
  });
  observer.observe(card);
  return () => {
    observer.disconnect();
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}

export function renderPreview({ highlightId, documentId, page, position }: PreviewTarget): Promise<PagePreview> {
  return renderPage({ key: highlightId, documentId, page, rects: anchorRects(position) });
}

let popover: HTMLElement | null = null;
let hideTimer: number | undefined;

export function hidePreview(immediately = false): void {
  window.clearTimeout(hideTimer);
  const close = (): void => {
    const box = popover;
    popover = null;
    if (!box) return;
    if (immediately) return box.remove();
    box.style.pointerEvents = 'none';
    box.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }], 120).onfinish = () => box.remove();
  };
  if (immediately) close();
  else {
    hideTimer = window.setTimeout(() => {
      // a locator losing focus must not close a popover the pointer is inside
      if (!popover?.matches(':hover')) close();
    }, HIDE_DELAY_MS);
  }
}

// Below the card (above when there is no room), nudged into the right margin. Never over the card.
function place(box: HTMLElement, card: DOMRect): void {
  const body = box.querySelector<HTMLElement>('.quote-peek-page')!;
  const frame = box.offsetHeight - body.offsetHeight;
  const room = Math.max(card.top, window.innerHeight - card.bottom) - 14 - frame;
  // a failure message only needs its own line
  body.style.height = body.dataset.failed ? '' : `${Math.max(80, Math.min(room, popupSize(window.innerHeight).height))}px`;
  const width = box.offsetWidth;
  const height = box.offsetHeight;
  const left = Math.min(card.right - width + RIGHT_NUDGE, window.innerWidth - width - 8);
  const top = card.bottom + 6 + height <= window.innerHeight ? card.bottom + 6 : card.top - height - 6;
  box.style.left = `${Math.max(8, left)}px`;
  box.style.top = `${Math.max(8, top)}px`;
}

const popupWidth = (): number => Math.min(window.innerWidth - 16, popupSize(window.innerHeight).width);

// Opens the page at the quote, no wider than its column or the popup, so the reader can scroll to the rest
function showPage(box: HTMLElement, body: HTMLElement, preview: PagePreview, reposition: () => void): void {
  const { canvas, focus, pageWidth } = preview;
  const frame = box.offsetWidth - body.offsetWidth;
  const room = popupWidth() - frame;
  const zoom = fitZoom(focus.width, room, popupSize(window.innerHeight));
  const width = Math.round(Math.min(focus.width * zoom, room));
  canvas.style.width = `${pageWidth * zoom}px`;
  body.replaceChildren(canvas);
  body.style.width = `${width}px`;
  // the vertical scrollbar must not eat into the column
  body.style.width = `${width + body.offsetWidth - body.clientWidth}px`;
  box.style.width = `${body.offsetWidth + frame}px`;
  reposition();
  mountPage(body, preview, zoom);
}

export function showPreview(target: PreviewTarget, card: HTMLElement): void {
  hidePreview(true);
  const box = document.body.appendChild(document.createElement('div'));
  popover = box;
  box.className = 'quote-peek motion-popover';
  const head = box.appendChild(document.createElement('div'));
  head.className = 'quote-peek-head';
  head.textContent = `p.${target.page} · ${target.title}`;
  const body = box.appendChild(document.createElement('div'));
  body.className = 'quote-peek-page';
  body.textContent = 'Loading…';
  box.addEventListener('mouseenter', () => window.clearTimeout(hideTimer));
  box.addEventListener('mouseleave', (event) => {
    if (!event.buttons) return hidePreview();
    // dragging the scrollbar may leave the box: decide on release
    window.addEventListener('mouseup', (up) => popover === box && !box.contains(up.target as Node) && hidePreview(), { once: true });
  });
  box.style.width = `${popupWidth()}px`;
  const reposition = (): void => place(box, card.getBoundingClientRect());
  reposition();

  void renderPreview(target)
    .then((preview) => {
      if (popover !== box) return; // closed or replaced while rendering
      showPage(box, body, preview, reposition);
    })
    .catch((err) => {
      console.error('[peek]', err);
      if (popover !== box) return;
      body.dataset.failed = 'true';
      body.textContent = 'Preview unavailable';
      reposition();
    });
}
