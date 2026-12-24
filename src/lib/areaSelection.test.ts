import { describe, expect, it } from 'vitest';
import { areaBetween } from './areaSelection';

const page = { width: 600, height: 800 };

describe('areaBetween', () => {
  it('spans the two corners of a drag', () => {
    expect(areaBetween({ x: 100, y: 200 }, { x: 300, y: 260 }, page)).toEqual({ x: 100, y: 200, width: 200, height: 60 });
  });

  it('gives the same box when dragged from the bottom right', () => {
    expect(areaBetween({ x: 300, y: 260 }, { x: 100, y: 200 }, page)).toEqual({ x: 100, y: 200, width: 200, height: 60 });
  });

  it('stops at the edges of the page', () => {
    expect(areaBetween({ x: 500, y: 700 }, { x: 900, y: 990 }, page)).toEqual({ x: 500, y: 700, width: 100, height: 100 });
    expect(areaBetween({ x: 50, y: 60 }, { x: -20, y: -5 }, page)).toEqual({ x: 0, y: 0, width: 50, height: 60 });
  });

  it('is nothing for a click or a sliver', () => {
    expect(areaBetween({ x: 100, y: 100 }, { x: 101, y: 102 }, page)).toBeNull();
    expect(areaBetween({ x: 100, y: 100 }, { x: 400, y: 103 }, page)).toBeNull();
  });

  it('is nothing for a drag that stays outside the page', () => {
    expect(areaBetween({ x: 610, y: 100 }, { x: 700, y: 300 }, page)).toBeNull();
  });

  it('is nothing when the page has no size yet', () => {
    expect(areaBetween({ x: NaN, y: NaN }, { x: NaN, y: NaN }, { width: 0, height: 0 })).toBeNull();
  });
});
