import { pointInRects, type Rect } from './highlightGeometry';

export interface AnchorShape {
  id: string;
  rects: Rect[];
}

const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const overlaps = (a: AnchorShape, b: AnchorShape): boolean =>
  a.rects.some((ra) => b.rects.some((rb) => intersects(ra, rb)));

// Overlapping anchors get different lanes so their underlines can sit side by side.
export function anchorLanes(items: AnchorShape[]): Map<string, number> {
  const lanes = new Map<string, number>();
  const placed: { item: AnchorShape; lane: number }[] = [];
  for (const item of items) {
    let lane = 0;
    while (placed.some((p) => p.lane === lane && overlaps(p.item, item))) lane++;
    placed.push({ item, lane });
    lanes.set(item.id, lane);
  }
  return lanes;
}

const area = (rects: Rect[]): number => rects.reduce((sum, r) => sum + r.width * r.height, 0);

// Ids of every anchor under the point, smallest (most specific) first.
export function hitsAt(point: { x: number; y: number }, items: AnchorShape[], pad = 0): string[] {
  return items
    .filter((item) => pointInRects(point, item.rects, pad))
    .sort((a, b) => area(a.rects) - area(b.rects))
    .map((item) => item.id);
}

// Connected groups of overlapping anchors; groups and members keep input order.
export function overlapGroups(items: AnchorShape[]): string[][] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (overlaps(items[i], items[j])) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, string[]>();
  items.forEach((item, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), item.id]);
  });
  return [...groups.values()];
}
