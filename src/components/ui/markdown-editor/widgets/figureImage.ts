import { loadDocument } from '@/components/pdf/pagePreview';
import type { Rect } from '@/lib/highlightGeometry';

export interface FigureTarget {
  highlightId: string;
  documentId: string;
  page: number;
  area: Rect;
}

const SCALE = 4; // 288 DPI: a PDF unit is 1/72 inch
const MAX_PIXELS = 8_000_000;
const MAX_IMAGES = 24;
const TURN_MS = 10_000; // a PDF that hangs must not hold up the other figures

// PNGs, not canvases: they stay compressed, and one can show in two panes
const images = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

async function draw({ documentId, page: pageNumber, area }: FigureTarget): Promise<string> {
  const page = await (await loadDocument(documentId)).getPage(pageNumber);
  const scale = Math.min(SCALE, Math.sqrt(MAX_PIXELS / (area.width * area.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(area.width * scale);
  canvas.height = Math.round(area.height * scale);
  const canvasContext = canvas.getContext('2d');
  if (!canvasContext) throw new Error('no 2d context');
  const viewport = page.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale });
  await page.render({ canvasContext, viewport }).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw new Error('could not encode the figure');
  return URL.createObjectURL(blob);
}

/** Address of the picture of a captured area, drawn from the PDF. */
export function figureImage(target: FigureTarget): Promise<string> {
  const known = images.get(target.highlightId);
  if (known) {
    images.delete(target.highlightId);
    images.set(target.highlightId, known);
    return known;
  }
  // One at a time: few documents stay open, and a note may show figures from many.
  // The retry is for a document that a hover preview closed meanwhile.
  const image = queue.then(() => draw(target).catch(() => draw(target)));
  queue = queue.then(() => Promise.race([image.catch(() => {}), new Promise((resolve) => window.setTimeout(resolve, TURN_MS))]));
  image.catch(() => images.delete(target.highlightId));
  images.set(target.highlightId, image);
  if (images.size > MAX_IMAGES) {
    const [oldest, url] = images.entries().next().value as [string, Promise<string>];
    images.delete(oldest);
    // a card still waiting for it has loaded it by then
    void url.then((u) => window.setTimeout(() => URL.revokeObjectURL(u), 10_000)).catch(() => {});
  }
  return image;
}
