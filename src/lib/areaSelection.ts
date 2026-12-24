import type { Rect } from './highlightGeometry';

interface Point {
  x: number;
  y: number;
}

// Smaller than a line of text, so a click or a shaky start is not a figure
const MIN_SIDE = 10;

const clamp = (value: number, max: number): number => Math.max(0, Math.min(value, max));

/** The box between two corners of a drag, kept inside the page. Null when nothing useful was drawn. */
export function areaBetween(from: Point, to: Point, page: { width: number; height: number }): Rect | null {
  const [x1, x2] = [clamp(from.x, page.width), clamp(to.x, page.width)];
  const [y1, y2] = [clamp(from.y, page.height), clamp(to.y, page.height)];
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  // written this way round so NaN counts as too small
  return width >= MIN_SIDE && height >= MIN_SIDE ? { x: Math.min(x1, x2), y: Math.min(y1, y2), width, height } : null;
}
