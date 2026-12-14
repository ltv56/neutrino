export type TooltipPlacement =
  | 'top' | 'bottom' | 'left' | 'right'
  | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

interface Size {
  width: number;
  height: number;
}

interface Box extends Size {
  left: number;
  top: number;
}

const GAP = 4;
const MARGIN = 4;

const OPPOSITE: Record<TooltipSide, TooltipSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Flips to the other side when it does not fit, then keeps the tooltip inside the window. */
export function placeTooltip(
  trigger: Box,
  tip: Size,
  view: Size,
  placement: TooltipPlacement
): { left: number; top: number; side: TooltipSide } {
  const [wanted, align] = placement.split('-') as [TooltipSide, 'left' | 'right' | undefined];
  const room: Record<TooltipSide, boolean> = {
    top: trigger.top - GAP - tip.height >= MARGIN,
    bottom: trigger.top + trigger.height + GAP + tip.height <= view.height - MARGIN,
    left: trigger.left - GAP - tip.width >= MARGIN,
    right: trigger.left + trigger.width + GAP + tip.width <= view.width - MARGIN,
  };
  const side = room[wanted] ? wanted : OPPOSITE[wanted];

  let left = trigger.left + (trigger.width - tip.width) / 2;
  if (align === 'left') left = trigger.left;
  if (align === 'right') left = trigger.left + trigger.width - tip.width;
  let top = trigger.top + (trigger.height - tip.height) / 2;

  if (side === 'top') top = trigger.top - tip.height - GAP;
  if (side === 'bottom') top = trigger.top + trigger.height + GAP;
  if (side === 'left') left = trigger.left - tip.width - GAP;
  if (side === 'right') left = trigger.left + trigger.width + GAP;

  const clamp = (value: number, max: number): number => Math.max(MARGIN, Math.min(value, max - MARGIN));
  return { left: clamp(left, view.width - tip.width), top: clamp(top, view.height - tip.height), side };
}
