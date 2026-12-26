import { describe, expect, it } from 'vitest';
import { fitView, keepInside, zoomAround } from './panZoom';

describe('fitView', () => {
  it('shows a large drawing whole and in the middle', () => {
    expect(fitView({ width: 1000, height: 200 }, { width: 500, height: 400 })).toEqual({ scale: 0.5, x: 0, y: 150 });
  });

  it('enlarges a small drawing only a little', () => {
    expect(fitView({ width: 100, height: 100 }, { width: 1000, height: 1000 })).toEqual({ scale: 1.5, x: 425, y: 425 });
  });

  it('answers for a drawing or a window without a size', () => {
    expect(fitView({ width: 0, height: 0 }, { width: 500, height: 400 }).scale).toBe(1.5);
    expect(fitView({ width: 100, height: 100 }, { width: 0, height: 0 }).scale).toBe(1);
  });
});

describe('zoomAround', () => {
  const range = { min: 0.25, max: 4 };

  it('keeps the place under the pointer where it is', () => {
    const view = { scale: 1, x: 10, y: 20 };
    const at = { x: 110, y: 70 };
    const next = zoomAround(view, 2, at, range);
    expect(next.scale).toBe(2);
    expect((at.x - next.x) / next.scale).toBeCloseTo((at.x - view.x) / view.scale);
    expect((at.y - next.y) / next.scale).toBeCloseTo((at.y - view.y) / view.scale);
  });

  it('stops at the ends of the range without moving', () => {
    const view = { scale: 4, x: 3, y: 4 };
    expect(zoomAround(view, 9, { x: 50, y: 50 }, range)).toEqual(view);
    expect(zoomAround(view, 0.01, { x: 0, y: 0 }, range).scale).toBe(0.25);
  });
});

describe('keepInside', () => {
  const stage = { width: 100, height: 100 };

  it('lets a drawing larger than the window go to its edges and no further', () => {
    const drawing = { width: 200, height: 200 };
    expect(keepInside({ scale: 1, x: 30, y: -300 }, drawing, stage)).toEqual({ scale: 1, x: 0, y: -100 });
    expect(keepInside({ scale: 1, x: -40, y: -60 }, drawing, stage)).toEqual({ scale: 1, x: -40, y: -60 });
  });

  it('keeps a smaller drawing whole', () => {
    expect(keepInside({ scale: 0.5, x: -9, y: 90 }, { width: 100, height: 40 }, stage)).toEqual({ scale: 0.5, x: 0, y: 80 });
  });
});
