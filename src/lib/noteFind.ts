import { findTables } from './markdownTable';
import { findInPage, foldPage } from './pdfFind';
import { parseQuoteLine } from './quoteToNote';
import { splitPageSuffix } from './wikilink';

export interface NoteMatch {
  from: number;
  to: number;
}

type Zone = readonly [from: number, to: number];

interface Zones {
  /** Syntax the note does not show: a match there could not be seen. */
  hidden: Zone[];
  /** Where a replacement would break a link or change what a source said. */
  locked: Zone[];
}

function readZones(text: string): Zones {
  const hidden: Zone[] = [];
  const locked: Zone[] = [];
  for (const { 0: whole, 1: open, 2: inner, index } of text.matchAll(/(!?\[\[)([^\]\n]+)\]\]/g)) {
    const start = index + open.length;
    const end = index + whole.length;
    const pipe = inner.indexOf('|');
    if (open === '![[') {
      hidden.push([index, end]);
      locked.push([index, end]);
    } else if (pipe !== -1) {
      hidden.push([index, start + pipe + 1], [end - 2, end]);
      locked.push([index, start + pipe + 1]);
    } else {
      const kind = /^(?:doc|note):/i.exec(inner)?.[0].length ?? 0;
      const { title } = splitPageSuffix(inner.slice(kind));
      hidden.push([index, start + kind], [start + kind + title.length, end]);
      locked.push([index, end]);
    }
  }
  for (const { 0: address, index } of text.matchAll(/\]\([^)\n]+\)/g)) {
    hidden.push([index, index + address.length]);
    locked.push([index, index + address.length]);
  }
  for (const { 0: line, index } of text.matchAll(/^>.*$/gm)) {
    if (parseQuoteLine(line)) locked.push([index, index + line.length]);
  }
  for (const { from, to, rows } of findTables(text)) {
    // All but the cells: pipes, the rule, cells past the last column
    const between: Zone[] = [];
    let end = from;
    for (const cell of rows.flat()) {
      between.push([end, cell.from]);
      end = cell.to;
    }
    between.push([end, to]);
    for (const { 0: sign, index } of text.slice(from, to).matchAll(/\\\||<br\s*\/?>/gi)) {
      between.push([from + index, from + index + sign.length]);
    }
    hidden.push(...between);
    locked.push(...between);
  }
  return { hidden, locked };
}

const outside = (zones: Zone[]) => ({ from, to }: NoteMatch): boolean => !zones.some(([start, end]) => from < end && to > start);

/** Matches of what the reader sees, folded like the search in a PDF: case and accents do not count. */
export function findInNote(text: string, query: string): NoteMatch[] {
  const found = findInPage(foldPage([{ str: text }]), query).map(({ start, end }) => ({ from: start.offset, to: end.offset }));
  return found.length === 0 ? found : found.filter(outside(readZones(text).hidden));
}

const plain = (text: string): string => text.normalize('NFC').toLowerCase();

/** Matches that may be replaced. Accents count here, or "ma" would also replace "mà". */
export function findToReplace(text: string, query: string): NoteMatch[] {
  const needle = plain(query);
  if (needle.trim() === '') return [];

  // one entry per UTF-16 unit of the plain text: where the letter it came from starts and ends
  const letters: NoteMatch[] = [];
  let folded = '';
  for (const { 0: letter, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const small = plain(letter);
    const place = { from: index, to: index + letter.length };
    for (let i = 0; i < small.length; i++) letters.push(place);
    folded += small;
  }

  const found: NoteMatch[] = [];
  let at = folded.indexOf(needle);
  while (at !== -1) {
    const end = at + needle.length;
    const isWhole = letters[at] !== letters[at - 1] && letters[end - 1] !== letters[end];
    if (isWhole) found.push({ from: letters[at].from, to: letters[end - 1].to });
    at = folded.indexOf(needle, isWhole ? end : at + 1);
  }
  return found.length === 0 ? found : found.filter(outside(readZones(text).locked));
}

/** Index of the first match at or after a place, wrapping to the top; -1 without matches. */
export function nextMatch(found: NoteMatch[], at: number): number {
  if (found.length === 0) return -1;
  return Math.max(0, found.findIndex(({ from }) => from >= at));
}
