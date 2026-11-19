import { bounds, type Rect } from './highlightGeometry';

export interface MarkerSpot {
  side: 'left' | 'right';
  y: number;
}

// Marker sits in the margin next to the passage, level with its first line.
// Only a passage that stays in the left half goes left; full-width ones stay right.
export function markerSpot(rects: Rect[], pageWidth: number): MarkerSpot {
  const box = bounds(rects);
  return {
    side: box.x + box.width <= pageWidth / 2 ? 'left' : 'right',
    y: rects[0].y + rects[0].height / 2,
  };
}
