import type { Box, CitationPage, TextItem } from './types';

export interface LinePart extends TextItem {
  /** Where the part starts in the text of its line. */
  at: number;
}

export interface TextLine {
  page: number;
  text: string;
  left: number;
  right: number;
  y: number;
  height: number;
  parts: LinePart[];
}

// The stamp arXiv prints up the side of page one
const isStamp = ({ text, height }: TextItem): boolean => height >= 18 && /^arXiv:/.test(text.trim());

const continues = (line: TextLine, item: TextItem): boolean =>
  Math.abs(item.y - line.y) <= 0.55 * Math.max(line.height, item.height) &&
  item.x >= line.right - 3 &&
  item.x - line.right < 40;

/** Lines in the order of the file. A raised or lowered number stays in its line. */
export function linesOf({ items }: CitationPage, page: number): TextLine[] {
  const lines: TextLine[] = [];
  let line: TextLine | null = null;
  for (const item of items) {
    if (isStamp(item)) {
      line = null;
      continue;
    }
    if (item.text.trim()) {
      if (!line || !continues(line, item)) {
        line = { page, text: '', left: item.x, right: item.x, y: item.y, height: item.height, parts: [] };
        lines.push(line);
      } else if (item.x - line.right > 0.18 * line.height && !/\s$/.test(line.text)) {
        line.text += ' ';
      }
      if (item.height > line.height) {
        line.height = item.height;
        line.y = item.y;
      }
      line.parts.push({ ...item, at: line.text.length });
      line.text += item.text;
      line.right = Math.max(line.right, item.x + item.width);
    } else if (line && item.width > 0) {
      line.text += ' ';
    }
    if (item.endsLine) line = null;
  }
  return lines;
}

/** Lines of the whole paper, without page numbers and the headers and footers that repeat. */
export function bodyLines(pages: CitationPage[]): TextLine[] {
  const lines = pages.flatMap((page, i) => linesOf(page, i + 1));
  const keyOf = ({ text, y }: TextLine): string =>
    `${text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()}@${Math.round(y / 12)}`;
  const pagesWith = new Map<string, Set<number>>();
  for (const line of lines) {
    const key = keyOf(line);
    const seen = pagesWith.get(key) ?? new Set();
    pagesWith.set(key, seen.add(line.page));
  }
  return lines.filter((line) => !/^\d{1,3}$/.test(line.text.trim()) && (pagesWith.get(keyOf(line))?.size ?? 0) < 3);
}

/** Where a stretch of a line stands. The width of single letters is not known, so it is only about right. */
export function boxOf(line: TextLine, from: number, to: number): Box | null {
  let box: Box | null = null;
  for (const { at, text, x, y, width, height } of line.parts) {
    const start = Math.max(from - at, 0);
    const end = Math.min(to - at, text.length);
    if (start >= end || !text.slice(start, end).trim()) continue;
    const step = width / text.length;
    const part: Box = [x + step * start, y - height * 0.2, x + step * end, y + height * 0.8];
    box = box
      ? [Math.min(box[0], part[0]), Math.min(box[1], part[1]), Math.max(box[2], part[2]), Math.max(box[3], part[3])]
      : part;
  }
  return box;
}

/** One text from several lines, with split words joined again. */
export function joinLines(lines: TextLine[]): string {
  return lines
    .reduce((text, line) => {
      const next = line.text.trim();
      if (!text) return next;
      return /\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next) ? text.slice(0, -1) + next : `${text} ${next}`;
    }, '')
    .replace(/\s+/g, ' ');
}
