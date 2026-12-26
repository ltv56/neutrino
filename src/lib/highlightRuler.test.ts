import { describe, expect, it } from 'vitest';
import type { Highlight, HighlightPosition } from '@/types';
import { hitLabel, hitTicks, nextHitPage, nextInTick, rulerTicks, tickLabel } from './highlightRuler';

const at = (y: number): HighlightPosition => ({ rects: [{ x: 50, y, width: 100, height: 0 }] });
const make = (id: string, page: number, position: HighlightPosition, over: Partial<Highlight> = {}): Highlight =>
  ({ id, page_number: page, position_data: position, ...over }) as Highlight;

const ruler = { pages: 10, pageHeight: 800, length: 1000 };
const ids = (ticks: ReturnType<typeof rulerTicks>): string[][] => ticks.map((t) => t.highlights.map((h) => h.id));

describe('rulerTicks', () => {
  it('places a highlight by its page and its height on that page', () => {
    const ticks = rulerTicks([make('a', 1, at(0)), make('b', 3, at(400)), make('c', 10, at(200))], ruler);
    expect(ticks.map((t) => t.at)).toEqual([0, 0.25, 0.925]);
  });

  it('reads both ways a place is stored, and a figure', () => {
    const old = { x: 50, y: 400, width: 100, height: 0 };
    const ticks = rulerTicks([make('old', 1, old), make('figure', 2, { area: { x: 5, y: 400, width: 90, height: 90 } })], ruler);
    expect(ticks.map((t) => t.at)).toEqual([0.05, 0.15]);
  });

  it('puts them in reading order, whatever order they were made in', () => {
    expect(ids(rulerTicks([make('late', 8, at(0)), make('low', 2, at(700)), make('high', 2, at(100))], ruler))).toEqual([['high'], ['low'], ['late']]);
  });

  it('keeps a highlight outside its page within the part of that page', () => {
    // pages can differ in size, and only the one on screen is measured
    const ticks = rulerTicks([make('above', 2, at(-50)), make('below', 2, at(5000))], ruler);
    expect(ticks[0].at).toBe(0.1);
    expect(ticks[1].at).toBe(0.2);
  });

  it('starts at the top of the page when the place is missing or broken', () => {
    const ticks = rulerTicks([make('none', 2, { rects: [] }), make('broken', 5, {})], ruler);
    expect(ticks.map((t) => t.at)).toEqual([0.1, 0.4]);
  });

  it('leaves out pages the PDF does not have', () => {
    expect(ids(rulerTicks([make('zero', 0, at(0)), make('ok', 10, at(0)), make('over', 11, at(0))], ruler))).toEqual([['ok']]);
  });

  it('joins the ones too close to press apart, and never lets two ticks overlap', () => {
    const crowd = Array.from({ length: 60 }, (_, i) => make(String(i), 1 + Math.floor(i / 6), at((i % 6) * 130)));
    const ticks = rulerTicks(crowd, { ...ruler, length: 200 });
    expect(ticks.flatMap((t) => t.highlights)).toHaveLength(60);
    for (let i = 1; i < ticks.length; i++) expect((ticks[i].at - ticks[i - 1].at) * 200).toBeGreaterThanOrEqual(10);
  });

  it('spreads them again when there is more room', () => {
    const pair = [make('a', 1, at(0)), make('b', 1, at(80))];
    expect(ids(rulerTicks(pair, { ...ruler, length: 500 }))).toEqual([['a', 'b']]);
    expect(ids(rulerTicks(pair, { ...ruler, length: 2000 }))).toEqual([['a'], ['b']]);
  });

  it('handles a document of one page and one of 500', () => {
    expect(rulerTicks([make('a', 1, at(400))], { ...ruler, pages: 1 })[0].at).toBe(0.5);
    const book = Array.from({ length: 500 }, (_, i) => make(String(i), i + 1, at(0)));
    expect(rulerTicks(book, { ...ruler, pages: 500 }).length).toBeLessThanOrEqual(100);
  });

  it('is empty without highlights, or before the page and the room are known', () => {
    const one = [make('a', 1, at(0))];
    expect(rulerTicks([], ruler)).toEqual([]);
    expect(rulerTicks(one, { ...ruler, pages: 0 })).toEqual([]);
    expect(rulerTicks(one, { ...ruler, pageHeight: 0 })).toEqual([]);
    expect(rulerTicks(one, { ...ruler, length: 0 })).toEqual([]);
  });
});

describe('tickLabel', () => {
  const tick = (...highlights: Highlight[]) => ({ at: 0, highlights });

  it('says the page and how the text starts', () => {
    expect(tickLabel(tick(make('a', 12, at(0), { content: ' We  propose\na new ' })))).toBe('p. 12 · We propose a new');
    const long = tickLabel(tick(make('a', 1, at(0), { content: 'word '.repeat(40) })));
    expect(long.length).toBeLessThanOrEqual(70);
    expect(long.endsWith('…')).toBe(true);
  });

  it('falls back to the comment, then to the page alone', () => {
    expect(tickLabel(tick(make('a', 2, { area: { x: 0, y: 0, width: 1, height: 1 } }, { note: 'Look here' })))).toBe('p. 2 · Look here');
    expect(tickLabel(tick(make('a', 2, at(0))))).toBe('p. 2');
  });

  it('counts the ones that share a tick', () => {
    expect(tickLabel(tick(make('a', 3, at(0)), make('b', 3, at(9))))).toBe('2 highlights · p. 3');
    expect(tickLabel(tick(make('a', 3, at(0)), make('b', 5, at(9))))).toBe('2 highlights · p. 3–5');
  });
});

describe('nextInTick', () => {
  const tick = { at: 0, highlights: [make('a', 1, at(0)), make('b', 1, at(9))] };

  it('goes through a shared tick and starts over', () => {
    expect(nextInTick(tick, null).id).toBe('a');
    expect(nextInTick(tick, 'a').id).toBe('b');
    expect(nextInTick(tick, 'b').id).toBe('a');
    expect(nextInTick(tick, 'elsewhere').id).toBe('a');
  });
});

describe('hitTicks', () => {
  const size = { pages: 10, length: 1000 };

  it('puts one tick in the middle of every page with matches', () => {
    expect(hitTicks([0, 3, 0, 1], size)).toEqual([
      { at: 0.15, pages: [2], count: 3 },
      { at: 0.35, pages: [4], count: 1 },
    ]);
  });

  it('joins pages that are too close, and adds up their matches', () => {
    expect(hitTicks([2, 1, 0, 4], { pages: 100, length: 200 })).toEqual([{ at: 0.005, pages: [1, 2, 4], count: 7 }]);
    expect(hitTicks(Array(500).fill(1), { pages: 500, length: 1000 }).length).toBeLessThanOrEqual(100);
  });

  it('is empty without matches or room', () => {
    expect(hitTicks([], size)).toEqual([]);
    expect(hitTicks([0, 0], size)).toEqual([]);
    expect(hitTicks([1], { pages: 0, length: 1000 })).toEqual([]);
    expect(hitTicks([1], { pages: 1, length: -4 })).toEqual([]);
  });

  it('says where and how many', () => {
    expect(hitLabel({ at: 0, pages: [2], count: 1 })).toBe('p. 2 · 1 match');
    expect(hitLabel({ at: 0, pages: [2, 3, 5], count: 7 })).toBe('p. 2–5 · 7 matches');
  });

  it('goes to the first page, then on through the ones it joins', () => {
    const tick = { at: 0, pages: [2, 3, 5], count: 7 };
    expect(nextHitPage(tick, 9)).toBe(2);
    expect(nextHitPage(tick, 2)).toBe(3);
    expect(nextHitPage(tick, 5)).toBe(2);
  });
});
