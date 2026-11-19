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

export interface MarkerGroup {
  ids: string[];
  side: 'left' | 'right';
  y: number;
}

// Markers closer than minGap would overlap on screen, so they share one cycling marker
export function mergeNearbyMarkers(groups: MarkerGroup[], minGap: number): MarkerGroup[] {
  const merged: MarkerGroup[] = [];
  const open: Partial<Record<MarkerGroup['side'], MarkerGroup>> = {};
  for (const group of [...groups].sort((a, b) => a.y - b.y)) {
    const anchor = open[group.side];
    if (anchor && group.y - anchor.y < minGap) {
      anchor.ids.push(...group.ids);
    } else {
      const fresh = { ...group, ids: [...group.ids] };
      open[group.side] = fresh;
      merged.push(fresh);
    }
  }
  return merged;
}
