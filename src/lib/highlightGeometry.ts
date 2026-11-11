export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const SAME_LINE_OVERLAP = 0.5;
// Text-layer spans are as tall as the font line box, taller than the glyphs.
const GLYPH_TRIM = 0.12;

function verticalOverlap(a: Rect, b: Rect): number {
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return Math.max(0, bottom - top) / Math.min(a.height, b.height);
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

export function mergeLineRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Rect[] = [];
  for (const rect of sorted) {
    const line = lines.find((l) => verticalOverlap(l, rect) > SAME_LINE_OVERLAP);
    if (line) Object.assign(line, union(line, rect));
    else lines.push({ ...rect });
  }
  return lines.sort((a, b) => a.y - b.y);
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
