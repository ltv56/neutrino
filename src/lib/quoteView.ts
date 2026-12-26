import { bounds, mergeLineRects, type Rect } from './highlightGeometry';

const CONTEXT = 42; // rows next to the quote that tell which column it is in
const BLIND_WIDTH = 300; // no text to measure, so a short highlight still gets surroundings
const MIN_WIDTH = 200; // narrower than a paper column, so the next column stays out
const PAD = 12;
const MIN_CONTENT = 0.6; // of the page width, so a title page is not blown up
const LEAD = 24; // space kept above a quote that is taller than the popup
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.2;
const ZOOM_STEP = 1.1;
const WHEEL_NOTCH = 100; // deltaY of one mouse wheel click
const RENDER_SCALE = 2.5; // drawn once, still sharp near the largest zoom
const MAX_PIXELS = 8_000_000; // whole pages are drawn, and some pages are posters

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

// exact at both ends, unlike from + (to - from) * t
const lerp = (from: number, to: number, t: number): number => from * (1 - t) + to * t;

// The column the quote sits in (x, width) and the quoted rows (y, height), in PDF units at scale 1
export function quoteFocus(rects: Rect[], textRects: Rect[], page: { width: number; height: number }): Rect {
  if (!rects.length) return { x: 0, y: 0, width: page.width, height: 0 };

  const quote = bounds(rects);
  const lines = mergeLineRects(textRects).filter(
    (l) =>
      l.y < quote.y + quote.height + CONTEXT &&
      l.y + l.height > quote.y - CONTEXT &&
      l.x < quote.x + quote.width &&
      l.x + l.width > quote.x
  );
  const shown = lines.length ? bounds([quote, ...lines]) : quote;
  const width = Math.min(page.width, Math.max(lines.length ? MIN_WIDTH : BLIND_WIDTH, shown.width + 2 * PAD));
  const x = clamp(shown.x + shown.width / 2 - width / 2, 0, page.width - width);
  return { x, y: quote.y, width, height: quote.height };
}

// The text of the page without its margins, in PDF units at scale 1
export function contentFocus(textRects: Rect[], page: { width: number; height: number }): Rect {
  if (!textRects.length) return { x: 0, y: 0, ...page };

  const text = bounds(textRects);
  const width = Math.min(page.width, Math.max(MIN_CONTENT * page.width, text.width + 2 * PAD));
  const x = clamp(text.x + text.width / 2 - width / 2, 0, page.width - width);
  const y = Math.max(0, text.y - PAD);
  return { x, y, width, height: Math.min(page.height, text.y + text.height + PAD) - y };
}

export interface PopupSize {
  width: number;
  height: number;
  minZoom: number; // a wider column scrolls sideways rather than turn tiny
  maxZoom: number;
}

// Window heights 600 / 800 / 1000 are the small, default and large steps, blended in between.
// Below the large one the page text is kept from outshouting the note.
export function popupSize(windowHeight: number): PopupSize {
  const grow = clamp((windowHeight - 600) / 200, 0, 1);
  const large = clamp((windowHeight - 800) / 200, 0, 1);
  return {
    width: Math.round(320 + 120 * grow),
    height: Math.round(110 + 70 * grow + 100 * large),
    minZoom: lerp(1.1, 1.2, large),
    maxZoom: lerp(1.25, 1.5, large),
  };
}

export function fitZoom(columnWidth: number, maxWidth: number, size: PopupSize): number {
  return clamp(maxWidth / columnWidth, size.minZoom, size.maxZoom);
}

export function renderScale(page: { width: number; height: number }): number {
  return Math.min(RENDER_SCALE, Math.sqrt(MAX_PIXELS / (page.width * page.height)));
}

// One mouse notch is one step; a touchpad pinch sends many small deltas and moves in proportion
export function wheelZoom(zoom: number, deltaY: number, { min, max } = { min: MIN_ZOOM, max: MAX_ZOOM }): number {
  // a zoom already outside the range may only come back towards it
  return clamp(zoom * ZOOM_STEP ** clamp(-deltaY / WHEEL_NOTCH, -1, 1), Math.min(min, zoom), Math.max(max, zoom));
}

// `matrix` places a text item on screen; only left-to-right text helps to find columns
export function uprightRect(matrix: number[], width: number, height: number): Rect | null {
  const [a, b, , , x, y] = matrix;
  return a > 0 && Math.abs(b) < a / 1000 ? { x, y: y - height, width, height } : null;
}

// New scroll offset after zooming by `ratio` around a point `pointer` pixels into the view
export function zoomedScroll(offset: number, pointer: number, ratio: number): number {
  return (offset + pointer) * ratio - pointer;
}

export function scrollTo(focus: Rect, zoom: number, view: { width: number; height: number }): { left: number; top: number } {
  const fits = focus.height * zoom + 2 * LEAD <= view.height;
  // a column that does not fit is read from the start of its lines
  const narrow = focus.width * zoom <= view.width;
  return {
    left: narrow ? (focus.x + focus.width / 2) * zoom - view.width / 2 : focus.x * zoom,
    top: fits ? (focus.y + focus.height / 2) * zoom - view.height / 2 : focus.y * zoom - LEAD,
  };
}
