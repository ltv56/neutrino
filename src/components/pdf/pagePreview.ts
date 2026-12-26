import * as pdfjsLib from 'pdfjs-dist';
import { pdfService } from '@/services/pdf';
import type { Rect } from '@/lib/highlightGeometry';
import { contentFocus, quoteFocus, renderScale, scrollTo, uprightRect, wheelZoom, zoomedScroll } from '@/lib/quoteView';

// The viewer chunk that normally sets this may not be loaded when a preview opens
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export interface PageTarget {
  key: string;
  documentId: string;
  page: number;
  /** Marked, and the view opens on them. Without them it opens on the whole text of the page. */
  rects?: Rect[];
}

export interface PagePreview {
  canvas: HTMLCanvasElement;
  focus: Rect;
  pageWidth: number;
}

const MAX_DOCS = 2;
const MAX_PREVIEWS = 4; // whole pages are large bitmaps
const SCROLL_FADE_MS = 800;

const docs = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();
const previews = new Map<string, Promise<PagePreview>>();

export function loadDocument(documentId: string): Promise<pdfjsLib.PDFDocumentProxy> {
  let doc = docs.get(documentId);
  if (!doc) {
    doc = pdfService.getFileUrl(documentId).then(
      (url) =>
        pdfjsLib.getDocument({
          url,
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

// The promise is cached, so a hover that lands while the prefetch is running joins it
export function renderPage(target: PageTarget): Promise<PagePreview> {
  let preview = previews.get(target.key);
  if (!preview) {
    preview = drawPage(target);
    preview.catch(() => previews.delete(target.key));
    previews.set(target.key, preview);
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

async function drawPage(target: PageTarget): Promise<PagePreview> {
  const page = await (await loadDocument(target.documentId)).getPage(target.page);
  const base = page.getViewport({ scale: 1 });
  const scale = renderScale(base);
  const viewport = page.getViewport({ scale });
  const rects = target.rects ?? [];
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  await page.render({ canvasContext: ctx, viewport }).promise;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(245, 197, 66, 0.55)';
  for (const r of rects) ctx.fillRect(r.x * scale, r.y * scale, r.width * scale, r.height * scale);
  // the text only sizes the view, so failing to read it must not lose the page
  const text = await textRects(page, base).catch(() => []);
  const focus = target.rects ? quoteFocus(rects, text, base) : contentFocus(text, base);
  return { canvas, focus, pageWidth: base.width };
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

function fadeScrollbar(body: HTMLElement): void {
  let idle: number | undefined;
  body.addEventListener('scroll', () => {
    body.classList.add('is-scrolling');
    window.clearTimeout(idle);
    idle = window.setTimeout(() => body.classList.remove('is-scrolling'), SCROLL_FADE_MS);
  });
}

/** Puts the page in its scroll box, at the part it was opened for. The box must already have its size. */
export function mountPage(body: HTMLElement, preview: PagePreview, zoom: number): void {
  const { canvas, focus, pageWidth } = preview;
  canvas.style.width = `${pageWidth * zoom}px`;
  if (canvas.parentElement !== body) body.replaceChildren(canvas);
  const { left, top } = scrollTo(focus, zoom, { width: body.clientWidth, height: body.clientHeight });
  body.scrollLeft = left;
  body.scrollTop = top;
  zoomOnWheel(body, canvas, pageWidth, zoom);
  // after the scroll above, which would light the bar up
  requestAnimationFrame(() => fadeScrollbar(body));
}
