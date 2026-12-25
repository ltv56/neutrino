import { describe, expect, it } from 'vitest';
import { columnWidth, floatCardPlacement, layoutCards, layoutWithLead, packCards } from './commentLayout';

const c = (id: string, anchorY: number, height = 40) => ({ id, anchorY, height });

describe('layoutWithLead', () => {
  const lead = (anchorY: number, height = 100) => ({ id: 'lead', anchorY, height });

  it('sits level with its place when the column is empty, kept inside the page', () => {
    expect(layoutWithLead(lead(200), [], 8, 600)).toEqual([{ id: 'lead', top: 200 }]);
    expect(layoutWithLead(lead(580), [], 8, 600)).toEqual([{ id: 'lead', top: 500 }]);
    expect(layoutWithLead(lead(300, 900), [], 8, 600)).toEqual([{ id: 'lead', top: 0 }]);
  });

  it('comes first above other cards, so it is never pushed out of view', () => {
    expect(layoutWithLead(lead(500), [c('b', 90), c('a', 10)], 8, 600)).toEqual([
      { id: 'lead', top: 0 },
      { id: 'a', top: 108 },
      { id: 'b', top: 156 },
    ]);
  });
});

describe('layoutCards', () => {
  it('returns empty for no cards', () => {
    expect(layoutCards([], 8)).toEqual([]);
  });

  it('keeps cards at their anchor when they do not overlap', () => {
    expect(layoutCards([c('a', 0), c('b', 100)], 8)).toEqual([
      { id: 'a', top: 0 },
      { id: 'b', top: 100 },
    ]);
  });

  it('pushes an overlapping card down by height plus gap', () => {
    expect(layoutCards([c('a', 0), c('b', 10)], 8)).toEqual([
      { id: 'a', top: 0 },
      { id: 'b', top: 48 },
    ]);
  });

  it('cascades through a chain of overlaps', () => {
    const tops = layoutCards([c('a', 0), c('b', 5), c('c', 10)], 8).map((l) => l.top);
    expect(tops).toEqual([0, 48, 96]);
  });

  it('sorts by anchor and keeps input ids', () => {
    const out = layoutCards([c('b', 100), c('a', 0)], 8);
    expect(out.map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('keeps the active card at its anchor and moves others around it', () => {
    const out = layoutCards([c('a', 0), c('b', 10), c('c', 20)], 8, 'b');
    const top = Object.fromEntries(out.map((l) => [l.id, l.top]));
    expect(top.b).toBe(10);
    expect(top.a).toBe(-38);
    expect(top.c).toBe(58);
  });

  it('shifts the whole stack down so nothing starts above minTop', () => {
    const out = layoutCards([c('a', 0), c('b', 10), c('c', 20)], 8, 'b', 0);
    const top = Object.fromEntries(out.map((l) => [l.id, l.top]));
    expect(top.a).toBe(0);
    expect(top.b).toBe(48);
    expect(top.c).toBe(96);
  });

  it('leaves cards alone when they already clear minTop', () => {
    expect(layoutCards([c('a', 50)], 8, undefined, 32)).toEqual([{ id: 'a', top: 50 }]);
  });
});

describe('floatCardPlacement', () => {
  const r = (x: number, y: number, width: number, height = 10) => ({ x, y, width, height });
  const page = { pageWidth: 600, pageHeight: 800, cardWidth: 240, minCardWidth: 200, cardHeight: 100, inset: 8 };

  it('puts the card on the right when the passage is in the left column', () => {
    expect(floatCardPlacement({ ...page, rects: [r(60, 200, 220), r(60, 212, 150)] })).toEqual({ left: 352, top: 200, width: 240 });
  });

  it('puts the card on the left when the passage is in the right column', () => {
    expect(floatCardPlacement({ ...page, rects: [r(320, 200, 220), r(320, 212, 150)] })).toEqual({ left: 8, top: 200, width: 240 });
  });

  it('narrows the card so it still fits beside the passage', () => {
    expect(floatCardPlacement({ ...page, rects: [r(236, 200, 300)] })).toEqual({ left: 8, top: 200, width: 220 });
  });

  it('puts the card under a full-width passage', () => {
    expect(floatCardPlacement({ ...page, rects: [r(60, 200, 480), r(60, 212, 300)] })).toEqual({ left: 60, top: 230, width: 240 });
  });

  it('puts the card above a full-width passage near the page bottom', () => {
    expect(floatCardPlacement({ ...page, rects: [r(60, 700, 480), r(60, 712, 300)] })).toEqual({ left: 60, top: 592, width: 240 });
  });

  it('goes under the passage when even the narrowest card does not fit beside it', () => {
    const narrow = { ...page, pageWidth: 400 };
    expect(floatCardPlacement({ ...narrow, rects: [r(40, 200, 150)] })).toEqual({ left: 40, top: 218, width: 240 });
  });

  it('keeps a side card on the page near the bottom', () => {
    expect(floatCardPlacement({ ...page, rects: [r(60, 760, 220)] })).toEqual({ left: 352, top: 700, width: 240 });
  });

  it('keeps an under card inside the page edges', () => {
    expect(floatCardPlacement({ ...page, rects: [r(400, 200, 190), r(10, 212, 580)] })).toEqual({ left: 352, top: 230, width: 240 });
  });
});

describe('packCards', () => {
  it('returns empty for no cards', () => {
    expect(packCards([], 8)).toEqual([]);
  });

  it('stacks cards from the top, ignoring how far down their anchors are', () => {
    expect(packCards([c('a', 300, 40), c('b', 500, 60)], 8)).toEqual([
      { id: 'a', top: 0 },
      { id: 'b', top: 48 },
    ]);
  });

  it('orders by anchor so the column follows the page', () => {
    expect(packCards([c('b', 500), c('a', 300)], 8).map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('starts at the given top', () => {
    expect(packCards([c('a', 300)], 8, 12)).toEqual([{ id: 'a', top: 12 }]);
  });
});

describe('columnWidth', () => {
  it('fills the room right of a centred page, up to a readable line', () => {
    expect(columnWidth(1160, 448)).toBe(332);
    expect(columnWidth(1400, 519)).toBe(400);
    expect(columnWidth(2500, 600)).toBe(400);
  });

  it('is never narrower than before, and stays inside the pane', () => {
    for (let container = 900; container <= 2600; container += 7) {
      for (let page = 300; page <= container - 64 - 260; page += 11) {
        const width = columnWidth(container, page);
        const side = (container - page) / 2;
        const left = side >= 276 ? side + page + 4 : (container - page - 260) / 2 + page;
        expect(width).toBeGreaterThanOrEqual(260);
        expect(left + width).toBeLessThanOrEqual(container - 12);
      }
    }
  });
});
