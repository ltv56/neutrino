import { describe, expect, it } from 'vitest';
import { placeTooltip } from './tooltipPosition';

const view = { width: 800, height: 600 };
const tip = { width: 100, height: 20 };
const box = (left: number, top: number) => ({ left, top, width: 20, height: 20 });

describe('placeTooltip', () => {
  it('centres above the trigger', () => {
    expect(placeTooltip(box(400, 300), tip, view, 'top')).toEqual({ left: 360, top: 276, side: 'top' });
  });

  it('flips below when there is no room above', () => {
    expect(placeTooltip(box(400, 5), tip, view, 'top')).toEqual({ left: 360, top: 29, side: 'bottom' });
  });

  it('stays inside the window at the right and left edges', () => {
    expect(placeTooltip(box(780, 300), tip, view, 'top').left).toBe(696);
    expect(placeTooltip(box(0, 300), tip, view, 'bottom').left).toBe(4);
  });

  it('flips a side tooltip and lines up the corner placements', () => {
    expect(placeTooltip(box(2, 300), tip, view, 'left')).toEqual({ left: 26, top: 300, side: 'right' });
    expect(placeTooltip(box(400, 300), tip, view, 'bottom-right')).toEqual({ left: 320, top: 324, side: 'bottom' });
  });
});
