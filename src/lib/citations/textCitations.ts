import { byAuthorYear } from './authorYear';
import type { ReferenceEntry } from './bibliography';
import { boxOf, type LinePart, type TextLine } from './lines';
import type { Citation } from './linkCitations';
import { plain } from './text';
import type { Box } from './types';

export interface TextCitation extends Citation {
  /** All that stand in the same brackets, such as [4-11]. */
  group: ReferenceEntry[] | null;
}

/** "5–7" in "3, 5–7": its numbers and where it stands in the text. */
interface NumberPart {
  numbers: number[];
  from: number;
  to: number;
}

interface NumberGroup {
  line: TextLine;
  parts: { numbers: number[]; boxes: Box[] }[];
}

const isBox = (box: Box | null): box is Box => box !== null;

const DASH = '[-–—−‑]';
const RAISED_NUMBERS = /^[\d\s,\-–—−‑]+$/;

/** "3, 5–7" -> 3 5 6 7; null when it is anything else or goes past the list. */
function readNumbers(text: string, count: number): NumberPart[] | null {
  const parts: NumberPart[] = [];
  let at = 0;
  for (const part of text.split(/[,;]/)) {
    const match = new RegExp(`^\\s*(\\d{1,3})\\s*(?:${DASH}\\s*(\\d{1,3}))?\\s*$`).exec(part);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to < from || to > count || to - from > 40) return null;
    parts.push({
      numbers: Array.from({ length: to - from + 1 }, (_, i) => from + i),
      from: at + part.search(/\S/),
      to: at + part.trimEnd().length,
    });
    at += part.length + 1;
  }
  return parts;
}

interface Bracketed {
  line: TextLine;
  inside: string;
  /** Where a stretch of `inside` stands. */
  boxesOf: (from: number, to: number) => Box[];
}

/** Text in square brackets that starts in a line; it may end in the next one. */
function bracketed(lines: TextLine[], pattern: RegExp): Bracketed[] {
  return lines.flatMap((line, i) => {
    const next = lines[i + 1] as TextLine | undefined;
    return [...`${line.text} ${next?.text ?? ''}`.matchAll(pattern)]
      .filter((match) => match.index < line.text.length)
      .map((match) => {
        const boxesOf = (from: number, to: number): Box[] => {
          const start = match.index + 1;
          const onNext = next?.page === line.page ? boxOf(next, start + from - line.text.length - 1, start + to - line.text.length - 1) : null;
          return [boxOf(line, start + from, start + to), onNext].filter(isBox);
        };
        return { line, inside: match[1], boxesOf };
      });
  });
}

function inBrackets(lines: TextLine[], count: number): NumberGroup[] {
  return bracketed(lines, /\[([\d\s,;\-–—−‑]{1,60})\]/g).flatMap(({ line, inside, boxesOf }) => {
    // a minus with spaces is an interval: "[2 − 15]"
    const parts = /\s−\s/.test(inside) ? null : readNumbers(inside, count);
    return parts ? [{ line, parts: parts.map(({ numbers, from, to }) => ({ numbers, boxes: boxesOf(from, to) })) }] : [];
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
      while (isRaised(line.parts[i + 1])) i++;
      const last = line.parts[i];
      // a comma at either end belongs to the sentence
      const text = line.text.slice(first.at, last.at + last.text.length).replace(/^(\s*),|,(\s*)$/g, '$1 $2');
      const parts = readNumbers(text, count);
      const before = line.text.slice(0, first.at).trimEnd();
      // after a unit or a base it is a power: "10²", "5 cm²"
      const isPower = /(?:^|\s)(?:10|R|r|cm|mm|m|km|s|χ)$/.test(before);
      if (!parts || isPower || !/[\p{L})”"’'.,;:%]$/u.test(before)) continue;
      const boxesOf = ({ from, to }: NumberPart): Box[] => [boxOf(line, first.at + from, first.at + to)].filter(isBox);
      groups.push({ line, parts: parts.map((part) => ({ numbers: part.numbers, boxes: boxesOf(part) })) });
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
  const reach = (groups: NumberGroup[]): number => new Set(groups.flatMap(({ parts }) => parts.flatMap(({ numbers }) => numbers))).size;
  // a paper has one style: the one that reaches more of the list
  const style = reach(styles[0]) >= reach(styles[1]) ? styles[0] : styles[1];
  if (reach(style) < Math.min(5, entries.length * 0.3)) return [];
  return style.flatMap(({ line, parts }) => {
    const group = parts.flatMap(({ numbers }) => numbers.map((n) => entries[n - 1]));
    return parts.flatMap(({ numbers, boxes }) =>
      numbers.map((n) => ({ page: line.page, entry: entries[n - 1], group, boxes }))
    );
  });
}

function byCode(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  return bracketed(lines, /\[([A-Z][^[\]]{2,120})\]/g).flatMap(({ line, inside, boxesOf }) =>
    [...inside.matchAll(/[^,;]+/g)].flatMap(({ 0: code, index }) => {
      const entry = entries.find(({ label }) => label === code.replace(/\s+/g, ''));
      const from = index + code.search(/\S/);
      return entry ? [{ page: line.page, entry, group: null, boxes: boxesOf(from, index + code.trimEnd().length) }] : [];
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

/** "Models such as Lee 2019": tries again with one word less in front. `skipped`: how much that left out. */
function byNames(
  entries: ReferenceEntry[],
  names: string,
  year: string
): { entry: ReferenceEntry; skipped: number } | null {
  let who = names;
  for (;;) {
    const entry = byAuthorYear(entries, `${who} ${year}`);
    if (entry) return { entry, skipped: names.length - who.length };
    if (!/^\S+\s+\p{Lu}/u.test(who)) return null;
    who = who.replace(/^\S+\s+/, '');
  }
}

function byName(lines: TextLine[], entries: ReferenceEntry[]): TextCitation[] {
  let text = '';
  const rows: { at: number; length: number; line: TextLine }[] = [];
  for (const line of lines) {
    const next = plain(line.text);
    if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next.trim())) text = text.slice(0, -1);
    else text += ' ';
    rows.push({ at: text.length, length: next.length, line });
    text += next;
  }

  const citations: TextCitation[] = [];
  let first = 0;
  for (const match of text.matchAll(NAMES_AND_YEARS)) {
    while (rows[first + 1] && rows[first + 1].at <= match.index) first++;
    const { page } = rows[first].line;
    const boxesOf = (from: number, to: number): Box[] => {
      const boxes: (Box | null)[] = [];
      for (let i = first; i < rows.length && rows[i].at < to; i++) {
        const { at, length, line } = rows[i];
        // without its accents a line can be shorter than on the page
        const scale = line.text.length / length;
        if (line.page === page) boxes.push(boxOf(line, Math.round((from - at) * scale), Math.round((to - at) * scale)));
      }
      return boxes.filter(isBox);
    };
    const yearsAt = match.index + match[0].length - match[2].length;
    let year = '';
    for (const { 0: part, index } of match[2].matchAll(/\d{4}[a-z]?|\b[a-z]\b/g)) {
      const isFirst = year === '';
      year = /^\d/.test(part) ? part : year.slice(0, 4) + part;
      const found = byNames(entries, match[1], year);
      if (!found) continue;
      const from = isFirst ? match.index + found.skipped : yearsAt + index;
      citations.push({ page, entry: found.entry, group: null, boxes: boxesOf(from, yearsAt + index + part.length) });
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
