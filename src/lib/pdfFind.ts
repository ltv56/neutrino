import { fold } from './sidebarFilter';
import type { PdfTextItemLike } from './pdfTextExtraction';

// Same approach as pdf.js's PDFFindController: join the page's items, fold them, and map matches back to the items.

/** `item` counts text items only, like the text layer's `textDivs`. */
export interface TextPoint {
  item: number;
  offset: number;
}

export interface TextSpan {
  start: TextPoint;
  end: TextPoint;
}

/** The searchable text of a page; character `i` came from `starts[i]`..`ends[i]` of item `items[i]`. */
export interface FoldedPage {
  text: string;
  items: number[];
  starts: number[];
  ends: number[];
}

/** `page` is 1-based, `index` counts matches inside that page. */
export interface MatchRef {
  page: number;
  index: number;
}

/** Matches per page, undefined while the page has not been searched. */
export type MatchCounts = ReadonlyArray<number | undefined>;

const PLAIN: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u00AD': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
};

const foldChar = (ch: string): string => (ch < '\u0080' ? ch.toLowerCase() : PLAIN[ch] ?? fold(ch));

export function foldPage(content: ReadonlyArray<PdfTextItemLike | object>): FoldedPage {
  const chars: string[] = [];
  const items: number[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let item = -1;
  let afterHyphen = false;

  const push = (ch: string, start: number, end: number): void => {
    chars.push(ch);
    items.push(item);
    starts.push(start);
    ends.push(end);
  };
  const pushSpace = (start: number, end: number): void => {
    if (chars.length > 0 && chars[chars.length - 1] !== ' ') push(' ', start, end);
  };

  for (const entry of content) {
    const { str, hasEOL } = entry as PdfTextItemLike;
    if (typeof str !== 'string') continue;
    item += 1;
    let offset = 0;
    for (const ch of str) {
      const start = offset;
      offset += ch.length;
      if (/\s/.test(ch)) {
        afterHyphen = false;
        pushSpace(start, offset);
        continue;
      }
      const folded = foldChar(ch);
      if (folded === '') {
        // a mark on its own belongs to the letter before it
        if (items[items.length - 1] === item) ends[ends.length - 1] = offset;
        continue;
      }
      // Dropped after a letter: "self-attention" broken at its own hyphen looks the same as a hyphenated "atten-tion"
      afterHyphen = folded === '-' && /\p{L}/u.test(chars[chars.length - 1] ?? '');
      if (afterHyphen) continue;
      // by UTF-16 unit, as indexOf counts them
      for (let i = 0; i < folded.length; i++) push(folded[i], start, offset);
    }
    if (hasEOL && !afterHyphen) pushSpace(str.length, str.length);
  }

  return { text: chars.join(''), items, starts, ends };
}

export function findInPage(page: FoldedPage, query: string): TextSpan[] {
  // the page has no hyphen after a letter, so "-based" can only be found as "based"
  const needle = foldPage([{ str: query }]).text.trim().replace(/^-(?=\p{L})/u, '');
  if (needle === '') return [];
  const spans: TextSpan[] = [];
  for (let at = page.text.indexOf(needle); at !== -1; at = page.text.indexOf(needle, at + needle.length)) {
    const last = at + needle.length - 1;
    spans.push({
      start: { item: page.items[at], offset: page.starts[at] },
      end: { item: page.items[last], offset: page.ends[last] },
    });
  }
  return spans;
}

/** The match to show first: from the page being read on, wrapping. 'pending' when a page before it is not searched yet. */
export function firstMatch(counts: MatchCounts, fromPage: number): MatchRef | 'pending' | null {
  for (let i = 0; i < counts.length; i++) {
    const page = ((fromPage - 1 + i) % counts.length) + 1;
    const count = counts[page - 1];
    if (count === undefined) return 'pending';
    if (count > 0) return { page, index: 0 };
  }
  return null;
}

/** 'pending' when a page on the way is not searched yet. */
export function stepMatch(counts: MatchCounts, from: MatchRef, dir: 1 | -1): MatchRef | 'pending' {
  const inPage = from.index + dir;
  if (inPage >= 0 && inPage < (counts[from.page - 1] ?? 0)) return { page: from.page, index: inPage };
  const total = counts.length;
  for (let i = 1; i <= total; i++) {
    const page = ((from.page - 1 + dir * i + total * 2) % total) + 1;
    const count = counts[page - 1];
    if (count === undefined) return 'pending';
    if (count > 0) return { page, index: dir === 1 ? 0 : count - 1 };
  }
  return from;
}
