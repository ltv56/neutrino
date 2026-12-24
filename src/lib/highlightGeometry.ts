import type { HighlightPosition } from '@/types';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const SAME_LINE_OVERLAP = 0.5;
// Pieces of one line are at most this far apart (times the line height); a wider gap is a column gutter.
const MAX_GAP_RATIO = 1;
// Text-layer spans are as tall as the font line box, taller than the glyphs.
const GLYPH_TRIM = 0.12;

function verticalOverlap(a: Rect, b: Rect): number {
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return Math.max(0, bottom - top) / Math.min(a.height, b.height);
}

function horizontalGap(a: Rect, b: Rect): number {
  return Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function bounds(rects: Rect[]): Rect {
  return rects.reduce(union);
}

export function scaleRects(rects: Rect[], scale: number): Rect[] {
  return rects.map((r) => ({ x: r.x * scale, y: r.y * scale, width: r.width * scale, height: r.height * scale }));
}

export function mergeLineRects(rects: Rect[]): Rect[] {
  // left to right, so each piece meets the end of the line it belongs to
  const sorted = [...rects].sort((a, b) => a.x - b.x || a.y - b.y);
  const lines: Rect[] = [];
  for (const rect of sorted) {
    const line = lines.find(
      (l) =>
        verticalOverlap(l, rect) > SAME_LINE_OVERLAP &&
        horizontalGap(l, rect) <= MAX_GAP_RATIO * Math.min(l.height, rect.height)
    );
    if (line) Object.assign(line, union(line, rect));
    else lines.push({ ...rect });
  }
  return lines.sort((a, b) => a.y - b.y || a.x - b.x);
}

export function trimToGlyph(rect: Rect, ratio = GLYPH_TRIM): Rect {
  const cut = rect.height * ratio;
  return { ...rect, y: rect.y + cut, height: rect.height - cut * 2 };
}

export function normalizeHighlightRects(rects: Rect[]): Rect[] {
  return mergeLineRects(rects).map((r) => trimToGlyph(r));
}

export function pointInRects(point: { x: number; y: number }, rects: Rect[], pad = 0): boolean {
  return rects.some(
    (r) =>
      point.x >= r.x - pad &&
      point.x <= r.x + r.width + pad &&
      point.y >= r.y - pad &&
      point.y <= r.y + r.height + pad
  );
}

// Handles both stored formats: a single rect or the multi-line `rects` list.
export function anchorRects(position: HighlightPosition): Rect[] {
  if (position.area) return [position.area];
  const raw = position.rects ?? [{ x: position.x!, y: position.y!, width: position.width!, height: position.height! }];
  // Older versions also saved line-break boxes (no width) and wrapper boxes starting at the page edge
  const inked = raw.filter((r) => r.width > 0);
  const inside = inked.filter((r) => r.x > 0);
  return normalizeHighlightRects(inside.length ? inside : inked);
}
