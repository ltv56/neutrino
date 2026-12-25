import { markdownLanguage } from '@codemirror/lang-markdown';
import { wikiLinkLabel } from './wikilink';

export type ColumnAlign = 'left' | 'center' | 'right' | null;

export interface TableCell {
  /** The cell's text without the spaces around it. */
  from: number;
  to: number;
}

export interface NoteTable {
  from: number;
  to: number;
  align: ColumnAlign[];
  /** The header first. Every row has one cell per column. */
  rows: TableCell[][];
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RULE_CELL = /^:?-+:?$/;

function splitRow(line: string, offset: number): TableCell[] {
  const cells: TableCell[] = [];
  let start = line.length - line.trimStart().length;
  if (line[start] === '|') start++;
  const add = (end: number): void => {
    const raw = line.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    // Between "|   |" typing starts one space in, as in a filled cell
    const from = offset + start + (raw.trim() === '' ? Math.min(1, raw.length) : lead);
    cells.push({ from, to: from + raw.trim().length });
  };
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') {
      add(i);
      start = i + 1;
    }
  }
  if (line.slice(start).trim() !== '') add(line.length);
  return cells;
}

function readAlign(line: string, columns: number): ColumnAlign[] | null {
  if (!line.includes('|') || !/^[\s|:-]+$/.test(line)) return null;
  const cells = splitRow(line, 0).map(({ from, to }) => line.slice(from, to));
  if (cells.length !== columns || !cells.every((cell) => RULE_CELL.test(cell))) return null;
  return cells.map((cell) => {
    if (cell.endsWith(':')) return cell.startsWith(':') ? 'center' : 'right';
    return cell.startsWith(':') ? 'left' : null;
  });
}

const mayBeRow = (line: string): boolean => line.includes('|') && !/^(?: {4}|\t| {0,3}>)/.test(line) && !FENCE.test(line);

/** The Markdown tables of a note. Unlike GFM, a line without a pipe ends one: text typed under a table stays text. */
export function findTables(text: string): NoteTable[] {
  if (!text.includes('|')) return [];
  const tables: NoteTable[] = [];
  const lines = text.split('\n');
  let fence: string | null = null;
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = offset;
    offset += line.length + 1;

    const mark = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      continue;
    }
    if (mark) {
      fence = mark;
      continue;
    }
    if (i + 1 >= lines.length || !mayBeRow(line)) continue;

    const header = splitRow(line, lineStart);
    const align = readAlign(lines[i + 1], header.length);
    if (!align || header.length === 0) continue;

    const rows = [header];
    i++;
    offset += lines[i].length + 1;
    while (i + 1 < lines.length && mayBeRow(lines[i + 1])) {
      i++;
      const cells = splitRow(lines[i], offset).slice(0, header.length);
      const end = offset + lines[i].length;
      while (cells.length < header.length) cells.push({ from: end, to: end });
      rows.push(cells);
      offset = end + 1;
    }
    tables.push({ from: lineStart, to: offset - 1, align, rows });
  }
  return tables;
}

export type CellMark = 'strong' | 'em' | 'strike' | 'code' | 'link';

export interface CellPart {
  text: string;
  marks: CellMark[];
  /** The inside of [[...]] when the part is a wiki link. */
  wikiLink?: string;
}

const MARKS: Record<string, CellMark> = {
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  Strikethrough: 'strike',
  InlineCode: 'code',
  Link: 'link',
};
const SIGNS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark', 'URL', 'LinkTitle']);
// Makes any text a paragraph: a cell takes no headings or lists
const PARAGRAPH = '. ';

/** What a cell shows, as runs of text. */
export function cellParts(cell: string): CellPart[] {
  const source = PARAGRAPH + cell.replace(/\\\|/g, '|');
  const marks: CellMark[][] = Array.from({ length: source.length }, () => []);
  const hidden = new Set<number>();
  const breaks = new Set<number>();
  const hide = (from: number, to: number): void => {
    for (let i = from; i < to; i++) hidden.add(i);
  };
  hide(0, PARAGRAPH.length);

  markdownLanguage.parser.parse(source).iterate({
    enter: ({ name, from, to, node }) => {
      // [a] alone is not a link
      const mark = name === 'Link' && !node.getChild('URL') ? undefined : MARKS[name];
      if (mark) for (let i = from; i < to; i++) marks[i].push(mark);
      else if (name === 'Escape') hidden.add(from);
      else if (name === 'HTMLTag' && /^<br\s*\/?>$/i.test(source.slice(from, to))) {
        breaks.add(from);
        hide(from + 1, to);
      } else if (SIGNS.has(name)) {
        const parent = node.parent;
        if (parent && parent.name in MARKS && (parent.name !== 'Link' || parent.getChild('URL'))) hide(from, to);
      }
    },
  });

  const links = new Map<number, RegExpMatchArray>();
  for (const match of source.matchAll(/!?\[\[([^\]]+)\]\]/g)) {
    if (!marks[match.index].includes('code')) links.set(match.index, match);
  }

  const parts: CellPart[] = [];
  for (let i = 0; i < source.length; i++) {
    const link = links.get(i);
    if (link) {
      parts.push({ text: wikiLinkLabel(link[1]), marks: marks[i], wikiLink: link[1] });
      i += link[0].length - 1;
    } else if (breaks.has(i)) {
      parts.push({ text: '\n', marks: [] });
    } else if (!hidden.has(i)) {
      const last = parts[parts.length - 1];
      if (last && last.wikiLink === undefined && last.text !== '\n' && last.marks.join() === marks[i].join()) last.text += source[i];
      else parts.push({ text: source[i], marks: marks[i] });
    }
  }
  return parts;
}
