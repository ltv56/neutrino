import * as pdfjsLib from 'pdfjs-dist';
import { pdfService } from '@/services/pdf';
import { anchorRects } from '@/lib/highlightGeometry';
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

const SCALE = 2;
const MIN_CROP_WIDTH = 300; // PDF units, so a short highlight keeps some context
const WIDTH = 560;
const RIGHT_NUDGE = 80;
const CROP_HEIGHT = 100; // PDF units around the highlight
const MAX_DOCS = 2;
const MAX_CROPS = 20;
const HIDE_DELAY_MS = 150;

const docs = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();
const crops = new Map<string, Promise<HTMLCanvasElement>>();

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
export function renderCrop(target: PreviewTarget): Promise<HTMLCanvasElement> {
  let crop = crops.get(target.highlightId);
  if (!crop) {
    crop = drawCrop(target);
    crop.catch(() => crops.delete(target.highlightId));
    crops.set(target.highlightId, crop);
    if (crops.size > MAX_CROPS) crops.delete(crops.keys().next().value as string);
  }
  return crop;
}

async function drawCrop(target: PreviewTarget): Promise<HTMLCanvasElement> {
  const page = await (await loadDocument(target.documentId)).getPage(target.page);
  const viewport = page.getViewport({ scale: SCALE });
  const rects = anchorRects(target.position);
  const middle = rects.length ? (rects[0].y + rects[rects.length - 1].y) / 2 : 0;
  const top = Math.max(0, Math.min((middle - CROP_HEIGHT / 2) * SCALE, viewport.height - CROP_HEIGHT * SCALE));
  const canvas = document.createElement('canvas');
  const from = rects.length ? Math.min(...rects.map((r) => r.x)) - 12 : 0;
  const to = rects.length ? Math.max(...rects.map((r) => r.x + r.width)) + 12 : viewport.width / SCALE;
  const width = Math.min(viewport.width, Math.max(MIN_CROP_WIDTH, to - from) * SCALE);
  const left = Math.max(0, Math.min(((from + to) / 2) * SCALE - width / 2, viewport.width - width));
  canvas.width = width;
  canvas.height = CROP_HEIGHT * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  await page.render({ canvasContext: ctx, viewport, transform: [1, 0, 0, 1, -left, -top] }).promise;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(245, 197, 66, 0.55)';
  for (const r of rects) ctx.fillRect(r.x * SCALE - left, r.y * SCALE - top, r.width * SCALE, r.height * SCALE);
  return canvas;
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
  else hideTimer = window.setTimeout(close, HIDE_DELAY_MS);
}

// Below the card (above when there is no room), nudged into the right margin. Never over the card.
function place(box: HTMLElement, card: DOMRect): void {
  box.style.width = `${Math.min(window.innerWidth - 16, WIDTH)}px`;
  const { width, height } = box.getBoundingClientRect();
  const left = Math.min(card.right - width + RIGHT_NUDGE, window.innerWidth - width - 8);
  const top = card.bottom + 6 + height <= window.innerHeight ? card.bottom + 6 : card.top - height - 6;
  box.style.left = `${Math.max(8, left)}px`;
  box.style.top = `${Math.max(8, top)}px`;
}

export function showPreview(target: PreviewTarget, card: HTMLElement): void {
  hidePreview(true);
  const box = document.body.appendChild(document.createElement('div'));
  popover = box;
  box.className = 'quote-peek motion-popover';
  const head = box.appendChild(document.createElement('div'));
  head.textContent = `p.${target.page} · ${target.title}`;
  const body = box.appendChild(document.createElement('div'));
  body.className = 'quote-peek-page';
  body.textContent = 'Loading…';
  box.addEventListener('mouseenter', () => window.clearTimeout(hideTimer));
  box.addEventListener('mouseleave', () => hidePreview());
  const reposition = (): void => place(box, card.getBoundingClientRect());
  reposition();

  void renderCrop(target)
    .then((canvas) => {
      if (popover !== box) return; // closed or replaced while rendering
      body.replaceChildren(canvas);
      reposition();
    })
    .catch((err) => {
      console.error('[peek]', err);
      if (popover === box) body.textContent = 'Preview unavailable';
    });
}
