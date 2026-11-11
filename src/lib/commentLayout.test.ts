import { describe, expect, it } from 'vitest';
import { layoutCards } from './commentLayout';

const c = (id: string, anchorY: number, height = 40) => ({ id, anchorY, height });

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
