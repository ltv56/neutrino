import { describe, expect, it } from 'vitest';
import { hoverIndicatorBox } from './slidingHover';

const container = { left: 100, top: 50, width: 400, height: 200 };

describe('hoverIndicatorBox', () => {
  it('places the box relative to the container', () => {
    const item = { left: 130, top: 70, width: 80, height: 24 };
    expect(hoverIndicatorBox(item, container, { left: 0, top: 0 })).toEqual({ x: 30, y: 20, width: 80, height: 24 });
  });

  it('adds the container scroll so the box follows scrolled content', () => {
    const item = { left: 130, top: 70, width: 80, height: 24 };
    expect(hoverIndicatorBox(item, container, { left: 60, top: 15 })).toEqual({ x: 90, y: 35, width: 80, height: 24 });
  });

  it('rounds to whole pixels to avoid blurry edges', () => {
    const item = { left: 130.4, top: 70.6, width: 80.5, height: 23.5 };
    expect(hoverIndicatorBox(item, container, { left: 0, top: 0 })).toEqual({ x: 30, y: 21, width: 81, height: 24 });
  });
});
