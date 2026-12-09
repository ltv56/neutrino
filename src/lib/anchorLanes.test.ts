import { describe, expect, it } from 'vitest';
import { anchorLanes, hitsAt, overlapGroups } from './anchorLanes';

const r = (x: number, y: number, width: number, height = 10) => ({ x, y, width, height });

describe('anchorLanes', () => {
  it('puts anchors that do not overlap on lane 0', () => {
    const lanes = anchorLanes([
      { id: 'a', rects: [r(0, 0, 100)] },
      { id: 'b', rects: [r(0, 50, 100)] },
    ]);
    expect([lanes.get('a'), lanes.get('b')]).toEqual([0, 0]);
  });

  it('moves an overlapping anchor to the next lane, in input order', () => {
    const lanes = anchorLanes([
      { id: 'sentence', rects: [r(0, 0, 200)] },
      { id: 'clause', rects: [r(0, 0, 80)] },
    ]);
    expect([lanes.get('sentence'), lanes.get('clause')]).toEqual([0, 1]);
  });

  it('reuses a free lane', () => {
    const lanes = anchorLanes([
      { id: 'a', rects: [r(0, 0, 100)] },
      { id: 'b', rects: [r(0, 0, 50)] },
      { id: 'c', rects: [r(60, 0, 30)] },
    ]);
    expect(lanes.get('c')).toBe(1);
  });

  it('treats touching edges on different lines as no overlap', () => {
    const lanes = anchorLanes([
      { id: 'a', rects: [r(0, 0, 100, 10)] },
      { id: 'b', rects: [r(0, 10, 100, 10)] },
    ]);
    expect(lanes.get('b')).toBe(0);
  });
});

describe('hitsAt', () => {
  const items = [
    { id: 'sentence', rects: [r(0, 0, 200)] },
    { id: 'clause', rects: [r(0, 0, 80)] },
    { id: 'far', rects: [r(0, 100, 50)] },
  ];

  it('returns the most specific (smallest) anchor first', () => {
    expect(hitsAt({ x: 10, y: 5 }, items)).toEqual(['clause', 'sentence']);
  });

  it('returns nothing when the point misses every anchor', () => {
    expect(hitsAt({ x: 500, y: 500 }, items)).toEqual([]);
  });

  it('honours padding', () => {
    expect(hitsAt({ x: 203, y: 5 }, items, 4)).toEqual(['sentence']);
  });
});

describe('overlapGroups', () => {
  it('keeps separate anchors in separate groups', () => {
    const groups = overlapGroups([
      { id: 'a', rects: [r(0, 0, 100)] },
      { id: 'b', rects: [r(0, 50, 100)] },
    ]);
    expect(groups).toEqual([['a'], ['b']]);
  });

  it('groups anchors that overlap, in input order', () => {
    const groups = overlapGroups([
      { id: 'a', rects: [r(0, 0, 200)] },
      { id: 'far', rects: [r(0, 100, 50)] },
      { id: 'b', rects: [r(0, 0, 80)] },
      { id: 'c', rects: [r(150, 0, 40)] },
    ]);
    expect(groups).toEqual([['a', 'b', 'c'], ['far']]);
  });

  it('chains through a middle anchor', () => {
    const groups = overlapGroups([
      { id: 'left', rects: [r(0, 0, 50)] },
      { id: 'right', rects: [r(90, 0, 50)] },
      { id: 'bridge', rects: [r(40, 0, 60)] },
    ]);
    expect(groups).toEqual([['left', 'right', 'bridge']]);
  });

  it('returns nothing for no anchors', () => {
    expect(overlapGroups([])).toEqual([]);
  });
});
