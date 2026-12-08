export interface SelectionToolbarInput {
  x: number;
  top: number;
  bottom: number;
  pageWidth: number;
  toolbarWidth: number;
  toolbarHeight: number;
  gap?: number;
  canvasOffset?: number;
}

export interface SelectionToolbarPlacement {
  left: number;
  top: number;
  placement: 'above' | 'below';
}

const MIN_TOP_EDGE = 4;

/**
 * Places the text-selection pill above the first selected line, flipping below only when
 * too close to the top of the page, and clamping horizontally within the canvas bounds.
 */
export function placeSelectionToolbar({
  x,
  top,
  bottom,
  pageWidth,
  toolbarWidth,
  toolbarHeight,
  gap = 6,
  canvasOffset = 0,
}: SelectionToolbarInput): SelectionToolbarPlacement {
  const aboveTop = top - toolbarHeight - gap;
  const fitsAbove = aboveTop >= MIN_TOP_EDGE;
  const maxX = Math.max(0, pageWidth - toolbarWidth);
  const clampedX = Math.max(0, Math.min(x, maxX));

  return {
    left: canvasOffset + clampedX,
    top: fitsAbove ? aboveTop : bottom + gap,
    placement: fitsAbove ? 'above' : 'below',
  };
}
