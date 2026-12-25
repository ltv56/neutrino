import type { PaperCitations, Reference } from './index';
import type { PaperFacts } from './library';
import type { Box } from './types';

interface Place {
  page: number;
  boxes: Box[];
}

/** A paper in the library that the open one cites, and where. */
export interface CitedPaper {
  paper: PaperFacts;
  reference: Reference;
  places: Place[];
}

/** `matches`: the paper in the library each reference stands for. The most cited first. */
export function citedHere({ references, citations }: PaperCitations, matches: (PaperFacts | null)[]): CitedPaper[] {
  const found = new Map<string, CitedPaper>();
  for (const { page, reference, boxes } of [...citations].sort((a, b) => a.page - b.page)) {
    const paper = matches[reference];
    if (!paper) continue;
    const cited = found.get(paper.id) ?? { paper, reference: references[reference], places: [] };
    cited.places.push({ page, boxes });
    found.set(paper.id, cited);
  }
  return [...found.values()].sort((a, b) => b.places.length - a.places.length);
}

/** The place to show on a click: from the page in view the first time, then one after the other. */
export function nextPlace(places: Place[], shown: number | null, page: number): number {
  if (shown !== null) return (shown + 1) % places.length;
  return Math.max(0, places.findIndex((place) => place.page >= page));
}
