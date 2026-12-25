import type { Reference } from './index';
import type { PaperFacts } from './library';
import type { CitingPaper } from './sameWork';
import type { Box } from './types';

/** A citation on the page in view. */
export interface PageCitation {
  reference: Reference;
  boxes: Box[];
  isLinked: boolean;
  /** The paper in the library it stands for. */
  paper: PaperFacts | null;
  /** The other papers of the reader that cite it too. */
  citing: CitingPaper[];
}

/** What is cited at a place: several for a range such as [4–11]. Papers in the library come first. */
export function citedAt(citations: PageCitation[], [left, bottom, right, top]: Box): PageCitation[] {
  const x = (left + right) / 2;
  const y = (bottom + top) / 2;
  const found = new Map<string, PageCitation>();
  for (const citation of citations) {
    const isHere = citation.boxes.some((box) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
    if (isHere && !found.has(citation.reference.text)) found.set(citation.reference.text, citation);
  }
  return [...found.values()].sort((a, b) => Number(b.paper !== null) - Number(a.paper !== null));
}

/** Links to the list of references, for citations the PDF gives none. */
export function linksFor(citations: PageCitation[]): { rect: Box; dest: unknown[] }[] {
  return citations
    .filter(({ isLinked }) => !isLinked)
    .flatMap(({ boxes, reference: { page, x, top } }) =>
      boxes.map((rect) => ({ rect, dest: [page - 1, { name: 'XYZ' }, x, top] }))
    );
}
