import { readBibliography, type ReferenceEntry } from './bibliography';
import { bodyLines } from './lines';
import { citationTargets, linkCitations, type Citation } from './linkCitations';
import { textCitations, type TextCitation } from './textCitations';
import type { Box, CitationPage } from './types';

/**
 * Links first. In a paper that has them, the text only adds what misses one:
 * a name, or a number in brackets where another number has a link, as in [4-11].
 */
function addMissing(linked: Citation[], fromText: TextCitation[]): Citation[] {
  if (linked.length === 0) return fromText;
  const left = new Map<number, Map<ReferenceEntry, number>>();
  for (const { page, entry } of linked) {
    const counts = left.get(page) ?? new Map<ReferenceEntry, number>();
    left.set(page, counts.set(entry, (counts.get(entry) ?? 0) + 1));
  }
  const missing = fromText.filter(({ page, entry, group }) => {
    const counts = left.get(page);
    const count = counts?.get(entry) ?? 0;
    if (count > 0) {
      counts?.set(entry, count - 1);
      return false;
    }
    return group === null || group.some((other) => counts?.has(other));
  });
  return [...linked, ...missing];
}

interface Found {
  entries: ReferenceEntry[];
  linked: Citation[];
  citations: Citation[];
}

/** The references of a paper and every place in its text that cites one. */
export function findCitations(pages: CitationPage[]): Found {
  const lines = bodyLines(pages);
  const entries = readBibliography(lines, citationTargets(pages));
  if (entries.length === 0) return { entries, linked: [], citations: [] };
  const linked = linkCitations(pages, lines, entries);
  return { entries, linked, citations: addMissing(linked, textCitations(lines, entries)) };
}

export interface Reference {
  text: string;
  /** Surnames, squashed. */
  authors: string[];
  page: number;
  x: number;
  top: number;
}

export interface PaperCitation {
  page: number;
  /** Index in the references. */
  reference: number;
  boxes: Box[];
  /** The PDF has a link there. */
  isLinked: boolean;
}

export interface PaperCitations {
  references: Reference[];
  citations: PaperCitation[];
}

/** What the viewer needs of `findCitations`, small enough to pass between threads. */
export function readPaper(pages: CitationPage[]): PaperCitations {
  const { entries, linked, citations } = findCitations(pages);
  const places = new Map(entries.map((entry, i) => [entry, i]));
  const isLinked = new Set(linked);
  return {
    references: entries.map(({ text, authors, page, x, y, height }) => ({ text, authors, page, x, top: y + height })),
    citations: citations.map((citation) => ({
      page: citation.page,
      reference: places.get(citation.entry) ?? -1,
      boxes: citation.boxes,
      isLinked: isLinked.has(citation),
    })),
  };
}
