import { describe, expect, it } from 'vitest';
import { contentFocus, fitZoom, popupSize, quoteFocus, renderScale, scrollTo, uprightRect, wheelZoom, zoomedScroll } from './quoteView';

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const page = { width: 600, height: 800 };

// `count` lines, 14 apart
const lines = (x: number, y: number, width: number, count: number) =>
  Array.from({ length: count }, (_, i) => r(x, y + i * 14, width, 10));

describe('quoteFocus', () => {
  it('spans whole text lines around a short quote', () => {
    expect(quoteFocus([r(200, 400, 80, 10)], lines(60, 372, 480, 5), page)).toEqual(r(48, 400, 504, 10));
  });

  it('stays in the quoted column', () => {
    const text = [...lines(50, 372, 240, 5), ...lines(310, 372, 240, 5)];
    const focus = quoteFocus([r(80, 400, 60, 10)], text, page);
    expect(focus.x).toBeLessThanOrEqual(50);
    expect(focus.x + focus.width).toBeGreaterThanOrEqual(290);
    expect(focus.x + focus.width).toBeLessThanOrEqual(310);
  });

  it('ignores lines far from the quote', () => {
    const focus = quoteFocus([r(200, 400, 80, 10)], [r(20, 40, 560, 10), ...lines(100, 386, 300, 3)], page);
    expect(focus.width).toBe(324);
  });

  it('falls back to a fixed width when the page has no text', () => {
    expect(quoteFocus([r(200, 400, 80, 10)], [], page)).toEqual(r(90, 400, 300, 10));
    expect(quoteFocus([r(5, 400, 80, 10)], [], page).x).toBe(0);
  });

  it('points at the top of the page when the highlight has no rects', () => {
    expect(quoteFocus([], [], page)).toEqual(r(0, 0, 600, 0));
  });
});

describe('zoom', () => {
  const regular = popupSize(800);

  it('fills the popup with the column, up to a limit', () => {
    expect(fitZoom(264, 422, regular)).toBe(1.25);
    expect(fitZoom(264, 302, regular)).toBeCloseTo(302 / 264);
    expect(fitZoom(264, 422, popupSize(1080))).toBe(1.5);
  });

  it('keeps a wide column readable instead of shrinking it', () => {
    expect(fitZoom(504, 422, regular)).toBe(1.1);
    expect(fitZoom(504, 422, popupSize(1080))).toBe(1.2);
  });

  it('moves one step per wheel notch and keeps within range', () => {
    expect(wheelZoom(1, -100)).toBeCloseTo(1.1);
    expect(wheelZoom(1.1, 100)).toBeCloseTo(1);
    expect(wheelZoom(1, -1000)).toBeCloseTo(1.1);
    expect(wheelZoom(2.2, -100)).toBe(2.2);
    expect(wheelZoom(0.8, 100)).toBe(0.8);
  });

  it('follows a touchpad pinch in small steps', () => {
    expect(wheelZoom(1, -4)).toBeCloseTo(1.1 ** 0.04);
    expect(wheelZoom(1, 0)).toBe(1);
  });

  it('takes another range, and never moves the wrong way from outside it', () => {
    const range = { min: 0.5, max: 3 };
    expect(wheelZoom(2.9, -100, range)).toBe(3);
    expect(wheelZoom(0.52, 100, range)).toBe(0.5);
    expect(wheelZoom(0.4, 100, range)).toBe(0.4);
    expect(wheelZoom(0.4, -100, range)).toBeCloseTo(0.44);
    expect(wheelZoom(3.4, -100, range)).toBe(3.4);
    expect(wheelZoom(3.4, 100, range)).toBeCloseTo(3.4 / 1.1);
  });

  it('keeps the point under the pointer still', () => {
    expect(zoomedScroll(100, 50, 2)).toBe(250);
  });
});

describe('popupSize', () => {
  const size = (width: number, height: number, minZoom: number, maxZoom: number) => ({ width, height, minZoom, maxZoom });

  it('is smallest in a small window', () => {
    expect(popupSize(500)).toEqual(size(320, 110, 1.1, 1.25));
    expect(popupSize(600)).toEqual(size(320, 110, 1.1, 1.25));
    expect(popupSize(700)).toEqual(size(380, 145, 1.1, 1.25));
  });

  it('stays modest at the default window and is roomier in a large one', () => {
    expect(popupSize(800)).toEqual(size(440, 180, 1.1, 1.25));
    expect(popupSize(1000)).toEqual(size(440, 280, 1.2, 1.5));
    expect(popupSize(1440)).toEqual(size(440, 280, 1.2, 1.5));
  });
});

describe('uprightRect', () => {
  it('boxes text that reads left to right on screen, rotated page or not', () => {
    expect(uprightRect([10, 0, 0, -10, 50, 92], 200, 10)).toEqual(r(50, 82, 200, 10));
  });

  it('skips sideways and upside-down text', () => {
    expect(uprightRect([0, -10, -10, 0, 30, 400], 300, 10)).toBeNull();
    expect(uprightRect([-10, 0, 0, 10, 300, 400], 200, 10)).toBeNull();
  });
});

describe('renderScale', () => {
  it('draws a paper page sharply', () => {
    expect(renderScale({ width: 612, height: 792 })).toBe(2.5);
  });

  it('keeps the bitmap of a poster-sized page bounded', () => {
    const scale = renderScale({ width: 2384, height: 3370 });
    expect(2384 * scale * 3370 * scale).toBeLessThanOrEqual(8_000_001);
  });
});

describe('scrollTo', () => {
  it('centres the quote', () => {
    expect(scrollTo(r(48, 400, 504, 10), 1, { width: 504, height: 400 })).toEqual({ left: 48, top: 205 });
  });

  it('starts at the left edge of a column wider than the popup', () => {
    expect(scrollTo(r(48, 400, 504, 10), 1.2, { width: 422, height: 320 }).left).toBeCloseTo(57.6);
  });

  it('starts at the first quoted line when the quote is taller than the popup', () => {
    expect(scrollTo(r(48, 100, 504, 500), 1, { width: 504, height: 400 }).top).toBe(76);
  });
});

describe('contentFocus', () => {
  it('is the text without the page margins', () => {
    expect(contentFocus(lines(60, 90, 480, 5), page)).toEqual(r(48, 78, 504, 90));
  });

  it('keeps both columns', () => {
    const focus = contentFocus([...lines(50, 100, 240, 5), ...lines(310, 100, 240, 5)], page);
    expect(focus).toMatchObject({ x: 38, width: 524 });
  });

  it('does not zoom into a page with a few words', () => {
    expect(contentFocus([r(280, 400, 40, 10)], page)).toMatchObject({ x: 120, width: 360 });
  });

  it('stays on the page', () => {
    expect(contentFocus([r(2, 4, 596, 790)], page)).toEqual(r(0, 0, 600, 800));
  });

  it('is the whole page when there is no text', () => {
    expect(contentFocus([], page)).toEqual(r(0, 0, 600, 800));
  });
});
