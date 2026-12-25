import type { ImportReport, OnDifferent } from '@/services/imports';
import { countOf, nameOfPaper } from './exportBundle';

export interface ImportSummary {
  added: string | null;
  /** What is left alone and needs no decision. */
  skipped: string[];
  missingPapers: string[];
  different: string[];
}

const MAX_NAMES = 5;

function joined(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function whatIsNew(r: ImportReport): string {
  const kinds: [number, string][] = [
    [r.new_sessions, 'session'],
    [r.new_papers, 'paper'],
    [r.new_notes, 'note'],
    [r.new_highlights, 'highlight'],
  ];
  return joined(kinds.filter(([n]) => n > 0).map(([n, noun]) => countOf(n, noun)));
}

const isOrAre = (n: number): string => (n === 1 ? 'is' : 'are');

export function summarizeImport(r: ImportReport): ImportSummary {
  const added = whatIsNew(r);
  const skipped: string[] = [];
  if (r.same > 0) skipped.push(`${countOf(r.same, 'item')} ${isOrAre(r.same)} already in your library.`);
  if (r.in_trash > 0) skipped.push(`${countOf(r.in_trash, 'item')} ${isOrAre(r.in_trash)} in the Trash and will be skipped.`);
  return {
    added: added ? `${added} will be added.` : null,
    skipped,
    missingPapers: r.missing_papers.map(nameOfPaper),
    different: [...r.different_notes, ...new Set(r.different_highlights.map((title) => `Highlights in ${nameOfPaper(title)}`))],
  };
}

export const listNames = (names: string[]): string =>
  names.length > MAX_NAMES ? `${names.slice(0, MAX_NAMES).join(', ')} and ${names.length - MAX_NAMES} more` : joined(names);

export function importDone(r: ImportReport, onDifferent: OnDifferent): string {
  const changed = r.different_notes.length + r.different_highlights.length;
  const parts = [whatIsNew(r) && `Imported ${whatIsNew(r)}`];
  if (changed > 0 && onDifferent === 'replace') parts.push(`Replaced ${countOf(changed, 'item')}`);
  if (changed > 0 && onDifferent === 'both') parts.push(`Kept both versions of ${countOf(changed, 'item')}`);
  return parts.filter(Boolean).join('. ') || 'Nothing to import';
}
