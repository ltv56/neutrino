export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface IndicatorBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Absolute children of a scrolling container move with its content, so scroll is added back.
export const hoverIndicatorBox = (
  item: BoxRect,
  container: BoxRect,
  scroll: { left: number; top: number }
): IndicatorBox => ({
  x: Math.round(item.left - container.left + scroll.left),
  y: Math.round(item.top - container.top + scroll.top),
  width: Math.round(item.width),
  height: Math.round(item.height),
});
