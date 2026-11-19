import { describe, expect, it } from 'vitest';
import { markerSpot, mergeNearbyMarkers, type MarkerGroup } from './commentMarker';

const r = (x: number, y: number, width: number, height = 10) => ({ x, y, width, height });
const PAGE = 600;

describe('markerSpot', () => {
  it('puts a left-column passage in the left margin', () => {
    expect(markerSpot([r(100, 200, 180), r(60, 212, 220)], PAGE).side).toBe('left');
  });

  it('puts a right-column passage in the right margin', () => {
    expect(markerSpot([r(320, 200, 220), r(320, 212, 120)], PAGE).side).toBe('right');
  });

  it('puts a full-width passage in the right margin', () => {
    expect(markerSpot([r(200, 200, 340), r(60, 212, 480), r(60, 224, 100)], PAGE).side).toBe('right');
  });

  it('lines up with the middle of the first line', () => {
    expect(markerSpot([r(100, 200, 180), r(60, 212, 220)], PAGE).y).toBe(205);
  });
});

describe('mergeNearbyMarkers', () => {
  const g = (id: string, y: number, side: 'left' | 'right' = 'right'): MarkerGroup => ({ ids: [id], side, y });

  it('keeps far apart markers separate', () => {
    expect(mergeNearbyMarkers([g('a', 100), g('b', 200)], 22)).toEqual([g('a', 100), g('b', 200)]);
  });

  it('merges two close markers on the same side, keeping the first y', () => {
    expect(mergeNearbyMarkers([g('a', 100), g('b', 112)], 22)).toEqual([{ ids: ['a', 'b'], side: 'right', y: 100 }]);
  });

  it('does not merge markers on different sides', () => {
    expect(mergeNearbyMarkers([g('a', 100, 'left'), g('b', 105, 'right')], 22)).toHaveLength(2);
  });

  it('merges a chain within minGap of the anchor into one marker', () => {
    expect(mergeNearbyMarkers([g('a', 100), g('b', 110), g('c', 120)], 22)).toEqual([
      { ids: ['a', 'b', 'c'], side: 'right', y: 100 },
    ]);
  });

  it('starts a new marker once a member is minGap or more below the anchor', () => {
    expect(mergeNearbyMarkers([g('a', 100), g('b', 115), g('c', 130)], 22)).toEqual([
      { ids: ['a', 'b'], side: 'right', y: 100 },
      g('c', 130),
    ]);
  });

  it('ignores input order and concatenates ids in y order', () => {
    expect(mergeNearbyMarkers([g('c', 130), g('b', 115), g('a', 100)], 22).map((m) => m.ids)).toEqual([['a', 'b'], ['c']]);
  });
});
