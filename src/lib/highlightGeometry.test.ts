import { describe, expect, it } from 'vitest';
import { anchorRects, mergeLineRects, normalizeHighlightRects, pointInRects, trimToGlyph } from './highlightGeometry';

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('mergeLineRects', () => {
  it('does not bridge the gutter between two columns', () => {
    const merged = mergeLineRects([r(10, 100, 120, 12), r(160, 100, 120, 12)]);
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.x)).toEqual([10, 160]);
  });

  it('still merges words separated by a normal space', () => {
    const merged = mergeLineRects([r(10, 100, 40, 12), r(56, 100, 40, 12)]);
    expect(merged).toHaveLength(1);
  });

  it('keeps each column in order across several lines', () => {
    const merged = mergeLineRects([
      r(10, 100, 120, 12), r(160, 100, 120, 12),
      r(10, 114, 120, 12), r(160, 114, 120, 12),
    ]);
    expect(merged.map((m) => [m.x, m.y])).toEqual([[10, 100], [160, 100], [10, 114], [160, 114]]);
  });

  it('returns nothing for no rects', () => {
    expect(mergeLineRects([])).toEqual([]);
  });

  it('merges rects on one visual line even when top and height differ a little', () => {
    const merged = mergeLineRects([r(10, 100, 40, 12), r(52, 101, 30, 10), r(90, 100, 20, 12)]);
    expect(merged).toEqual([r(10, 100, 100, 12)]);
  });

  it('keeps separate lines apart, top to bottom', () => {
    const merged = mergeLineRects([r(10, 130, 80, 12), r(10, 100, 80, 12)]);
    expect(merged.map((m) => m.y)).toEqual([100, 130]);
  });

  it('does not merge lines that only touch at the edges', () => {
    const merged = mergeLineRects([r(10, 100, 80, 14), r(10, 113, 80, 14)]);
    expect(merged).toHaveLength(2);
  });
});

describe('trimToGlyph', () => {
  it('shrinks top and bottom by the ratio, keeps x and width', () => {
    const t = trimToGlyph(r(10, 100, 50, 20), 0.1);
    expect(t.x).toBe(10);
    expect(t.width).toBe(50);
    expect(t.y).toBeCloseTo(102);
    expect(t.height).toBeCloseTo(16);
  });
});

describe('normalizeHighlightRects', () => {
  it('gives one rect per line with no vertical overlap between lines', () => {
    const out = normalizeHighlightRects([
      r(10, 100, 40, 14), r(52, 100, 40, 14),
      r(10, 113, 90, 14),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].y + out[0].height).toBeLessThanOrEqual(out[1].y);
  });
});

describe('pointInRects', () => {
  const rects = [r(10, 100, 80, 12), r(10, 114, 40, 12)];

  it('hits a point inside any rect', () => {
    expect(pointInRects({ x: 20, y: 120 }, rects)).toBe(true);
  });

  it('misses a point in the gap between lines', () => {
    expect(pointInRects({ x: 70, y: 120 }, rects)).toBe(false);
  });

  it('counts points within the padding', () => {
    expect(pointInRects({ x: 94, y: 105 }, rects, 5)).toBe(true);
    expect(pointInRects({ x: 94, y: 105 }, rects, 2)).toBe(false);
  });

  it('misses with no rects', () => {
    expect(pointInRects({ x: 0, y: 0 }, [])).toBe(false);
  });
});

describe('anchorRects', () => {
  it('reads the multi-rect format and merges per line', () => {
    const out = anchorRects({ rects: [r(10, 100, 40, 12), r(52, 100, 30, 12)] });
    expect(out).toHaveLength(1);
  });

  it('reads the legacy single-rect format', () => {
    const out = anchorRects({ x: 5, y: 10, width: 50, height: 10 });
    expect(out).toEqual([trimToGlyph(r(5, 10, 50, 10))]);
  });
});

describe('anchorRects of a captured area', () => {
  it('keeps the box as drawn', () => {
    expect(anchorRects({ area: r(0, 10, 300, 200) })).toEqual([r(0, 10, 300, 200)]);
  });
});

describe('anchorRects with legacy data', () => {
  it('ignores zero-width line breaks and page-edge wrapper boxes saved by older versions', () => {
    const out = anchorRects({ rects: [r(0, 73, 0, 13), r(0, 255, 273, 13), r(56, 255, 217, 13), r(56, 268, 200, 13)] });
    expect(out.map((o) => o.x)).toEqual([56, 56]);
  });

  it('keeps a lone rect at the page edge', () => {
    expect(anchorRects({ rects: [r(0, 10, 50, 12)] })).toHaveLength(1);
  });
});
