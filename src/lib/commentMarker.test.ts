import { describe, expect, it } from 'vitest';
import { markerSpot } from './commentMarker';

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
