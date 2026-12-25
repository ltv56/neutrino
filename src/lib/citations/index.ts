import { readBibliography, type ReferenceEntry } from './bibliography';
import { bodyLines } from './lines';
import { citationTargets, linkCitations, type Citation } from './linkCitations';
import { textCitations, type TextCitation } from './textCitations';
import type { CitationPage } from './types';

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

/** The references of a paper and every place in its text that cites one. */
export function findCitations(pages: CitationPage[]): { entries: ReferenceEntry[]; citations: Citation[] } {
  const lines = bodyLines(pages);
  const entries = readBibliography(lines, citationTargets(pages));
  if (entries.length === 0) return { entries, citations: [] };
  return { entries, citations: addMissing(linkCitations(pages, lines, entries), textCitations(lines, entries)) };
}
