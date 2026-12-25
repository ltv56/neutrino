import { byAuthorYear } from './authorYear';
import type { ReferenceEntry } from './bibliography';
import type { LinePart, TextLine } from './lines';
import type { Citation } from './linkCitations';
import { plain } from './text';

export interface TextCitation extends Citation {
  /** All that stand in the same brackets, such as [4-11]. */
  group: ReferenceEntry[] | null;
}

interface NumberGroup {
  line: TextLine;
  numbers: number[];
}

const DASH = '[-–—−‑]';
const RAISED_NUMBERS = /^[\d\s,\-–—−‑]+$/;

/** "3, 5–7" -> 3 5 6 7; null when it is anything else or goes past the list. */
function readNumbers(text: string, count: number): number[] | null {
  const numbers: number[] = [];
  for (const part of text.split(/[,;]/)) {
    const match = new RegExp(`^\\s*(\\d{1,3})\\s*(?:${DASH}\\s*(\\d{1,3}))?\\s*$`).exec(part);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to < from || to > count || to - from > 40) return null;
    for (let n = from; n <= to; n++) numbers.push(n);
  }
  return numbers;
}

/** Text in square brackets that starts in a line; it may end in the next one. */
function bracketed(lines: TextLine[], pattern: RegExp): { line: TextLine; inside: string }[] {
  return lines.flatMap((line, i) =>
    [...`${line.text} ${lines[i + 1]?.text ?? ''}`.matchAll(pattern)]
      .filter((match) => match.index < line.text.length)
      .map((match) => ({ line, inside: match[1] }))
  );
}

function inBrackets(lines: TextLine[], count: number): NumberGroup[] {
  return bracketed(lines, /\[([\d\s,;\-–—−‑]{1,60})\]/g).flatMap(({ line, inside }) => {
    // a minus with spaces is an interval: "[2 − 15]"
    const numbers = /\s−\s/.test(inside) ? null : readNumbers(inside, count);
    return numbers ? [{ line, numbers }] : [];
  });
}

function raised(lines: TextLine[], count: number): NumberGroup[] {
  const groups: NumberGroup[] = [];
  for (const line of lines) {
    const isRaised = (part: LinePart | undefined): part is LinePart =>
      part !== undefined &&
      part.height <= line.height * 0.78 &&
      part.y > line.y + line.height * 0.15 &&
      RAISED_NUMBERS.test(part.text);
    for (let i = 0; i < line.parts.length; i++) {
      const first = line.parts[i];
      if (!isRaised(first)) continue;
      let { text } = first;
      for (let next = line.parts[i + 1]; isRaised(next); next = line.parts[i + 1]) {
        text += next.text;
        i++;
      }
      const numbers = readNumbers(text.trim().replace(/^,|,$/g, ''), count);
      const before = line.text.slice(0, first.at).trimEnd();
      // after a unit or a base it is a power: "10²", "5 cm²"
      const isPower = /(?:^|\s)(?:10|R|r|cm|mm|m|km|s|χ)$/.test(before);
      if (numbers && /[\p{L})”"’'.,;:%]$/u.test(before) && !isPower) groups.push({ line, numbers });
    }
  }
  return withoutAddresses(groups, lines);
}

/** On page one, "Ann Lee1,2, Bo Chen3" gives the addresses of the authors. */
function withoutAddresses(groups: NumberGroup[], lines: TextLine[]): NumberGroup[] {
  const people = lines.filter((line) => {
    if (line.page !== 1 || groups.filter((group) => group.line === line).length < 2) return false;
    const words = line.text.replace(/[\d*†‡§,\s.]+/g, ' ').trim().split(' ');
    return words.filter((word) => /^(?:\p{Lu}|and$|&|de$|van$|von$|du$)/u.test(word)).length >= words.length * 0.8;
  });
  const isNear = ({ line }: NumberGroup): boolean =>
    line.page === 1 && people.some((row) => Math.abs(row.y - line.y) < 2.5 * row.height);
  return groups.filter((group) => !isNear(group));
}

function byNumber(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  const styles = [inBrackets(lines, entries.length), raised(lines, entries.length)];
  const reach = (groups: NumberGroup[]): number => new Set(groups.flatMap(({ numbers }) => numbers)).size;
  // a paper has one style: the one that reaches more of the list
  const style = reach(styles[0]) >= reach(styles[1]) ? styles[0] : styles[1];
  if (reach(style) < Math.min(5, entries.length * 0.3)) return [];
  return style.flatMap(({ line, numbers }) => {
    const group = numbers.map((n) => entries[n - 1]);
    return group.map((entry) => ({ page: line.page, entry, group }));
  });
}

function byCode(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  return bracketed(lines, /\[([A-Z][^[\]]{2,120})\]/g).flatMap(({ line, inside }) =>
    inside.split(/[,;]/).flatMap((code) => {
      const entry = entries.find(({ label }) => label === code.replace(/\s+/g, ''));
      return entry ? [{ page: line.page, entry, group: null }] : [];
    })
  );
}

const NAME =
  "(?:(?:van|von|de|der|den|di|la|le|del|da|du|dos)\\s+){0,3}\\p{Lu}[\\p{L}\\p{M}'’´`¨\\-]+(?:\\s\\p{Lu}[\\p{L}'’\\-]+){0,4}";
const YEAR = '(?:1[6-9]|20)\\d{2}[a-z]?';
// "Lee, Chen and Tran (2018a, b)", "Lee et al., 2018, 2019"
const NAMES_AND_YEARS = new RegExp(
  `(${NAME}(?:\\s*(?:,|and|&|,\\s*and)\\s*${NAME}){0,3}(?:\\s*,?\\s*et\\s*al\\.?)?)['’]?s?\\s*,?\\s*[(\\[]?\\s*` +
    `(${YEAR}(?:\\s*(?:,|and|&)\\s*(?:${YEAR}|[a-z]\\b(?!\\p{L})))*)`,
  'gu'
);

/** "Models such as Lee 2019": tries again with one word less in front. */
function byNames(entries: ReferenceEntry[], names: string, year: string): ReferenceEntry | null {
  let who = names;
  for (;;) {
    const entry = byAuthorYear(entries, `${who} ${year}`);
    if (entry || !/^\S+\s+\p{Lu}/u.test(who)) return entry;
    who = who.replace(/^\S+\s+/, '');
  }
}

function byName(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  let text = '';
  const starts: { at: number; page: number }[] = [];
  for (const line of lines) {
    const next = plain(line.text);
    if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next.trim())) text = text.slice(0, -1);
    else text += ' ';
    starts.push({ at: text.length, page: line.page });
    text += next;
  }

  const citations: TextCitation[] = [];
  let row = 0;
  for (const match of text.matchAll(NAMES_AND_YEARS)) {
    while (starts[row + 1] && starts[row + 1].at <= match.index) row++;
    let year = '';
    for (const part of match[2].split(/\s*(?:,|and|&)\s*/)) {
      year = /^\d/.test(part) ? part : year.slice(0, 4) + part;
      const entry = byNames(entries, match[1], year);
      if (entry) citations.push({ page: starts[row].page, entry, group: null });
    }
  }
  return citations;
}

/** Citations found from the text alone. */
export function textCitations(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  if (entries.length === 0) return [];
  const inList = new Set(entries.flatMap((entry) => entry.lines));
  const body = lines.filter((line) => !inList.has(line));
  const { label } = entries[0];
  if (label === null) return byName(body, entries);
  return /^\d/.test(label) ? byNumber(body, entries) : byCode(body, entries);
}
