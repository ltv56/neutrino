import type { Spot } from './pdfLinks';

export interface OutlineEntry {
  title: string;
  level: number;
  dest: string | unknown[];
}

/** What the viewer shows of a page, in PDF units: y grows upwards. */
export interface VisiblePart {
  page: number;
  top: number;
  bottom: number;
}

const isDest = (dest: unknown): dest is OutlineEntry['dest'] =>
  (typeof dest === 'string' && dest !== '') || (Array.isArray(dest) && dest.length > 0);

/** The outline of a PDF as a flat list. A heading without a place of its own leads to its first part. */
export function readOutline(nodes: unknown, level = 0): OutlineEntry[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.flatMap((node): OutlineEntry[] => {
    const { title, dest, items } = (node ?? {}) as Record<string, unknown>;
    // eslint-disable-next-line no-control-regex -- titles of some PDFs end in NUL
    const name = typeof title === 'string' ? title.replace(/[\s\u0000-\u001f]+/g, ' ').trim() : '';
    const parts = readOutline(items, name ? level + 1 : level);
    const target = isDest(dest) ? dest : parts[0]?.dest;
    return name && target ? [{ title: name, level, dest: target }, ...parts] : parts;
  });
}

const isAfter = (a: Spot, b: Spot): boolean =>
  a.page !== b.page ? a.page > b.page : (a.top ?? Infinity) < (b.top ?? Infinity);

/** Index of the section being read, -1 before the first one. */
export function currentEntry(spots: (Spot | null)[], view: VisiblePart, picked = -1): number {
  // a page that fits the viewer cannot scroll, so the entry picked there may sit below the middle
  const last = spots[picked];
  if (last?.page === view.page && (last.top === null || (last.top <= view.top && last.top >= view.bottom))) return picked;

  const middle = (view.top + view.bottom) / 2;
  let current = -1;
  spots.forEach((spot, i) => {
    if (!spot || spot.page > view.page || (spot.page === view.page && spot.top !== null && spot.top < middle)) return;
    const best = spots[current];
    if (!best || !isAfter(best, spot)) current = i;
  });
  return current;
}
