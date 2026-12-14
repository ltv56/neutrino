import * as pdfjsLib from 'pdfjs-dist';
import { pdfService } from '@/services/pdf';
import { anchorRects, type Rect } from '@/lib/highlightGeometry';
import { fitZoom, popupSize, quoteFocus, renderScale, scrollTo, uprightRect, wheelZoom, zoomedScroll } from '@/lib/quoteView';
import type { HighlightPosition } from '@/types';

// The viewer chunk that normally sets this may not be loaded when a note is hovered
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export interface PreviewTarget {
  highlightId: string;
  documentId: string;
  page: number;
  title: string;
  position: HighlightPosition;
}

const RIGHT_NUDGE = 80;
const MAX_DOCS = 2;
const MAX_PREVIEWS = 4; // whole pages are large bitmaps
const HIDE_DELAY_MS = 150;
const SCROLL_FADE_MS = 800;

const docs = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();
interface Preview {
  canvas: HTMLCanvasElement;
  focus: Rect;
  pageWidth: number;
}

const previews = new Map<string, Promise<Preview>>();

function loadDocument(documentId: string): Promise<pdfjsLib.PDFDocumentProxy> {
  let doc = docs.get(documentId);
  if (!doc) {
    doc = pdfService.getServerPort().then(
      (port) =>
        pdfjsLib.getDocument({
          url: `http://localhost:${port}/documents/${documentId}`,
          disableAutoFetch: true,
          isEvalSupported: false,
        }).promise
    );
    doc.catch(() => docs.delete(documentId));
  }
  docs.delete(documentId);
  docs.set(documentId, doc);
  for (const [id, old] of docs) {
    if (docs.size <= MAX_DOCS) break;
    docs.delete(id);
    void old.then((d) => d.destroy()).catch(() => {});
  }
  return doc;
}

// Opens the file ahead of a hover, without pushing another open document out
export function warmDocument(documentId: string): void {
  if (docs.size < MAX_DOCS && !docs.has(documentId)) void loadDocument(documentId).catch(() => {});
}

// Lazy: only for cards that scroll into view, and only once the main thread is idle
export function warmWhenSeen(card: HTMLElement, documentId: string): () => void {
  let idle: number | undefined;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    idle = window.requestIdleCallback(() => warmDocument(documentId), { timeout: 2000 });
  });
  observer.observe(card);
  return () => {
    observer.disconnect();
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}

// The promise is cached, so a hover that lands while the prefetch is running joins it
export function renderPreview(target: PreviewTarget): Promise<Preview> {
  let preview = previews.get(target.highlightId);
  if (!preview) {
    preview = drawPage(target);
    preview.catch(() => previews.delete(target.highlightId));
    previews.set(target.highlightId, preview);
    if (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value as string);
  }
  return preview;
}

async function textRects(page: pdfjsLib.PDFPageProxy, viewport: pdfjsLib.PageViewport): Promise<Rect[]> {
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim()) return [];
    return uprightRect(pdfjsLib.Util.transform(viewport.transform, item.transform), item.width, item.height) ?? [];
  });
}

async function drawPage(target: PreviewTarget): Promise<Preview> {
  const page = await (await loadDocument(target.documentId)).getPage(target.page);
  const base = page.getViewport({ scale: 1 });
  const scale = renderScale(base);
  const viewport = page.getViewport({ scale });
  const rects = anchorRects(target.position);
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  await page.render({ canvasContext: ctx, viewport }).promise;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(245, 197, 66, 0.55)';
  for (const r of rects) ctx.fillRect(r.x * scale, r.y * scale, r.width * scale, r.height * scale);
  // the text only sizes the column, so failing to read it must not lose the page
  const text = await textRects(page, base).catch(() => []);
  return { canvas, focus: quoteFocus(rects, text, base), pageWidth: base.width };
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

function zoomOnWheel(body: HTMLElement, canvas: HTMLCanvasElement, pageWidth: number, initial: number): void {
  let zoom = initial;
  body.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const next = wheelZoom(zoom, event.deltaY);
      const at = body.getBoundingClientRect();
      const { scrollLeft, scrollTop } = body;
      canvas.style.width = `${pageWidth * next}px`;
      body.scrollLeft = zoomedScroll(scrollLeft, event.clientX - at.left, next / zoom);
      body.scrollTop = zoomedScroll(scrollTop, event.clientY - at.top, next / zoom);
      zoom = next;
    },
    { passive: false }
  );
}

const popupWidth = (): number => Math.min(window.innerWidth - 16, popupSize(window.innerHeight).width);

function fadeScrollbar(body: HTMLElement): void {
  let idle: number | undefined;
  body.addEventListener('scroll', () => {
    body.classList.add('is-scrolling');
    window.clearTimeout(idle);
    idle = window.setTimeout(() => body.classList.remove('is-scrolling'), SCROLL_FADE_MS);
  });
}

// Opens the page at the quote, no wider than its column or the popup, so the reader can scroll to the rest
function showPage(box: HTMLElement, body: HTMLElement, preview: Preview, reposition: () => void): void {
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
  const { left, top } = scrollTo(focus, zoom, { width: body.clientWidth, height: body.clientHeight });
  body.scrollLeft = left;
  body.scrollTop = top;
  zoomOnWheel(body, canvas, pageWidth, zoom);
  fadeScrollbar(body);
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
