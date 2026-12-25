import { surnames } from './authors';
import { joinLines, type TextLine } from './lines';
import { median, plain, yearsIn } from './text';

interface Place {
  page: number;
  x: number | null;
  y: number | null;
}

interface RawEntry {
  page: number;
  x: number;
  y: number;
  height: number;
  /** "12" or "BMR+20"; null in a list by name. */
  label: string | null;
  lines: TextLine[];
  text: string;
}

export interface ReferenceEntry extends RawEntry {
  /** The text without its label and accents. */
  body: string;
  years: string[];
  authors: string[];
}

interface Start {
  line: number;
  label: string | null;
}

const HEADING =
  /^(?:\d+\.?\s*|[IVX]+\.\s*)?(?:references(?: and notes| cited)?|bibliography|literature cited|r eferences)\s*:?$/i;
const NUMBER_LABELS = [/^\s*\[\s*(\d{1,3})\s*\]\s*/, /^\s*(\d{1,3})\.\s*(?=\D|$)/, /^\s*(\d{1,3})\s+(?=[\p{Lu}“"])/u];
const CODE_LABEL = /^\s*\[([A-Z][A-Za-z+]*\d{2}[a-z]?)\]\s*/;
const PARTICLE = 'van|von|de|den|der|di|da|du|la|le|el|al|ten|ter';
const NAME_START = new RegExp(`^\\s*(?:[\\p{Lu}“"]|(?:${PARTICLE}|[’']t)\\b)`, 'u');
// "Merton RK." or "Cohen, J."
const AUTHOR_START = new RegExp(
  `^\\s*(?:(?:${PARTICLE})\\s)?\\p{Lu}[\\p{L}'’\\-]+(?:\\s\\p{Lu}[\\p{L}'’\\-]*\\p{Ll}[\\p{L}'’\\-]*)?,?\\s(?:\\p{Lu}\\.?[\\s\\-]?){1,3}[,.]`,
  'u'
);

/** Labels 1, 2, 3 ... at the start of lines; the longest run that reads like references. */
function numberedStarts(lines: TextLine[], from: number): Start[] {
  let best: Start[] = [];
  for (const pattern of NUMBER_LABELS) {
    const marks = lines.flatMap((line, i) => {
      const label = i < from ? undefined : pattern.exec(line.text)?.[1];
      return label === undefined ? [] : [{ line: i, number: Number(label) }];
    });
    marks.forEach((first, i) => {
      if (first.number !== 1) return;
      const run = [first];
      for (const mark of marks.slice(i + 1)) {
        const last = run[run.length - 1];
        if (mark.number === last.number + 1 && mark.line - last.line < 60) run.push(mark);
      }
      if (run.length < 5 || run.length <= best.length) return;
      const text = lines.slice(first.line, run[run.length - 1].line + 1).map((line) => line.text);
      if (yearsIn(text.join(' ')).length < run.length * 0.6) return;
      best = run.map(({ line, number }) => ({ line, label: String(number) }));
    });
  }
  return best;
}

/** A run of numbered sections, not of references: long parts, or before the heading. */
function isSections(starts: Start[], heading: number): boolean {
  const sizes = starts.map(({ line }, i) => (starts[i + 1]?.line ?? line + 3) - line);
  return median(sizes) > 12 || (heading >= 0 && starts[0].line < heading);
}

function looksLikeEntry(lines: TextLine[]): boolean {
  const text = plain(lines.map((line) => line.text).join(' '));
  return /^\s*\p{Lu}[\p{L}'’\- ]+,? /u.test(text) && /(?:19|20)\d{2}/.test(text.slice(0, 260));
}

/** Where the list ends: an appendix or another section after it. */
function endOfList(lines: TextLine[], from: number, size: number): number {
  const end = lines.findIndex((line, i) => {
    const text = line.text.trim();
    return (
      i > from + 15 &&
      line.height > size * 1.15 &&
      text.length > 6 &&
      !HEADING.test(text) &&
      /^(?:(?:[A-Z]|\d+)[.\s]*[A-Z][a-z]+|append|suppl)/i.test(text) &&
      !looksLikeEntry(lines.slice(i, i + 4))
    );
  });
  return end < 0 ? lines.length : end;
}

/** How far each line is from the left edge of its column. */
function indents(lines: TextLine[], size: number): number[] {
  const edges = new Map<number, number[]>();
  for (const { page, left, height } of lines) {
    if (Math.abs(height - size) < 1.2) edges.set(page, [...(edges.get(page) ?? []), left]);
  }
  return lines.map(({ page, left }) => {
    const near = (edges.get(page) ?? []).filter((edge) => Math.abs(edge - left) < 40);
    return near.length > 0 ? left - Math.min(...near) : 0;
  });
}

function namedStarts(lines: TextLine[], from: number, end: number, size: number, targets: Place[]): Start[] {
  const list = lines.slice(from, end);
  const indent = indents(list, size);
  const isHanging = indent.filter((by) => by > 5).length > list.length * 0.2;
  const isAuthor = list.map((line) => AUTHOR_START.test(plain(line.text)));
  const byAuthor = !isHanging && isAuthor.filter(Boolean).length > 8;

  const startsEntry = (i: number): boolean => {
    const line = list[i];
    const before = i > 0 ? list[i - 1] : null;
    if (isHanging) return indent[i] < 3 && NAME_START.test(line.text);
    if (byAuthor) return isAuthor[i] && !/(?:[,&]|\band)\s*$/.test(before?.text ?? '');
    const isAfterEnd = !before || before.page !== line.page || /[.)\]\d]\s*$/.test(before.text);
    return isAfterEnd && looksLikeEntry(list.slice(i, i + 3));
  };
  const isTarget = ({ page, y, left }: TextLine): boolean =>
    targets.some(
      (to) =>
        to.page === page && to.y !== null && to.y - y > -3 && to.y - y < 16 && (to.x === null || Math.abs(to.x - left) < 14)
    );

  return list.flatMap((line, i) => {
    if (Math.abs(line.height - size) > 1.6 || !/^\s*[\p{L}“"]/u.test(line.text)) return [];
    return startsEntry(i) || isTarget(line) ? [{ line: from + i, label: null }] : [];
  });
}

/** The last entry has no next one to end it: it ends where the lines stop being its own. */
function endOfLast(lines: TextLine[], from: number): number {
  const first = lines[from];
  let end = from + 1;
  while (
    end < lines.length &&
    end - from < 8 &&
    lines[end].page === first.page &&
    Math.abs(lines[end].height - first.height) < 1.2 &&
    lines[end - 1].y - lines[end].y < 2.2 * first.height
  ) {
    end++;
  }
  return end;
}

export function describeEntry(raw: RawEntry): ReferenceEntry {
  const unlabelled =
    raw.label === null ? raw.text : [...NUMBER_LABELS, CODE_LABEL].reduce((text, label) => text.replace(label, ''), raw.text);
  const body = plain(unlabelled);
  return { ...raw, body, years: yearsIn(body), authors: surnames(body) };
}

/** The references at the end of a paper. `targets` are the places its citation links lead to. */
export function readBibliography(lines: TextLine[], targets: Place[] = []): ReferenceEntry[] {
  const isHeading = (line: TextLine, i: number): boolean => i > lines.length * 0.2 && HEADING.test(plain(line.text.trim()));
  const firstHeading = lines.findIndex(isHeading);
  const lastHeading = lines.reduce((last, line, i) => (isHeading(line, i) ? i : last), -1);

  let starts = numberedStarts(lines, 0);
  if (starts.length > 0 && isSections(starts, firstHeading)) {
    starts = firstHeading < 0 ? [] : numberedStarts(lines, firstHeading + 1);
  }
  let end: number | null = null;
  if (starts.length === 0) {
    const codes = lines.flatMap((line, i): Start[] => {
      const label = i > lastHeading ? CODE_LABEL.exec(line.text)?.[1] : undefined;
      return label === undefined ? [] : [{ line: i, label }];
    });
    if (codes.length > 10) {
      starts = codes;
    } else if (lastHeading >= 0) {
      const from = lastHeading + 1;
      const size = median(lines.slice(from, from + 40).map((line) => line.height));
      end = endOfList(lines, from, size);
      starts = namedStarts(lines, from, end, size, targets);
    }
  }

  return starts.map(({ line, label }, i) => {
    const part = lines.slice(line, starts[i + 1]?.line ?? end ?? endOfLast(lines, line));
    const { page, left, y, height } = part[0];
    return describeEntry({ page, x: left, y, height, label, lines: part, text: joinLines(part) });
  });
}
