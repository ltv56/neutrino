import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { findMath, mathAt, mathSyntax, type Signs } from './markdownMath';
import { wikiLinkLabel } from './wikilink';

export type ColumnAlign = 'left' | 'center' | 'right' | null;

export interface TableCell {
  /** The cell's text without the spaces around it. */
  from: number;
  to: number;
  /** The row ends before this column. */
  isMissing?: true;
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
      while (cells.length < header.length) cells.push({ from: end, to: end, isMissing: true });
      rows.push(cells);
      offset = end + 1;
    }
    tables.push({ from: lineStart, to: offset - 1, align, rows });
  }
  return tables;
}

/** A cell as it is typed: real pipes and line breaks. */
export const decodeCell = (cell: string): string => cell.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n');

/** Text as it is written inside a cell. A pipe already escaped by hand stays as it is. */
export const escapeCell = (typed: string): string =>
  typed
    .replace(/(\\*)\|/g, (whole, slashes: string) => (slashes.length % 2 === 1 ? whole : `${slashes}\\|`))
    .replace(/\r?\n/g, '<br>');

/** Typed text as one cell. In a cell \| is a pipe, so the \| of a formula, a double bar, goes in by its name. */
export function encodeCell(typed: string): string {
  const text = typed.trim();
  const named = findMath(text).reduceRight((rest, { from, to }) => {
    const math = rest.slice(from, to).replace(/\\[\s\S](?=([a-z]?))/gi, (pair, letter: string) => (pair === '\\|' ? `\\Vert${letter && ' '}` : pair));
    return rest.slice(0, from) + math + rest.slice(to);
  }, text);
  return escapeCell(named);
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** What to replace to get from one text to another, or null when they are the same. */
export function smallestChange(old: string, next: string): TextChange | null {
  if (old === next) return null;
  let same = 0;
  while (same < old.length && old[same] === next[same]) same++;
  let end = 0;
  while (end < old.length - same && end < next.length - same && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  return { from: same, to: old.length - end, insert: next.slice(same, next.length - end) };
}

export interface CellChange extends TextChange {
  /** Where the cell's text starts afterwards. */
  start: number;
}

const endsWithPipe = (line: string): boolean => /(?:^|[^\\])(?:\\\\)*\|\s*$/.test(line);

/** The smallest change that puts `typed` in a cell, or null when nothing differs. */
export function cellChange(text: string, table: NoteTable, row: number, column: number, typed: string): CellChange | null {
  const cells = table.rows[row];
  const cell = cells[column];
  const value = encodeCell(typed);
  const lineStart = cell.from === 0 ? 0 : text.lastIndexOf('\n', cell.from - 1) + 1;
  const before = text.slice(lineStart, cell.from);

  if (cell.isMissing) {
    if (value === '') return null;
    const skipped = column - cells.findIndex(({ isMissing }) => isMissing);
    const isClosed = endsWithPipe(before);
    const lead = isClosed ? `${'  |'.repeat(skipped)} ` : `${' | '.repeat(skipped)} | `;
    return { from: cell.from, to: cell.from, insert: lead + value + (isClosed ? ' |' : ''), start: cell.from + lead.length };
  }

  const old = text.slice(cell.from, cell.to);
  if (old === value) return null;
  // Without a pipe in front, an empty first cell would vanish and "> a" would start a quote
  const lead = column === 0 && !before.includes('|') ? '| ' : '';
  // A backslash right before the next pipe would escape it
  const tail = /(?:^|[^\\])(?:\\\\)*\\$/.test(value) && text[cell.to] === '|' ? ' ' : '';
  const { from, to, insert } = smallestChange(old, lead + value + tail) ?? { from: 0, to: 0, insert: '' };
  return { from: cell.from + from, to: cell.from + to, insert, start: cell.from + lead.length };
}

export type TableAction =
  | 'rowAbove'
  | 'rowBelow'
  | 'deleteRow'
  | 'columnLeft'
  | 'columnRight'
  | 'deleteColumn'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight';

export interface CellPlace {
  row: number;
  column: number;
}

const rowOf = (cells: string[]): string => `| ${cells.join(' | ')} |`;

/** A table's text after an action, and the cell to go to. Null when the table cannot take it. */
export function editTable(source: string, action: TableAction, { row, column }: CellPlace): (CellPlace & { text: string }) | null {
  const [table] = findTables(source);
  const lines = source.split('\n');
  const width = table.rows[0].length;
  // The rule sits between the header and the first row
  const lineOf = (index: number): number => (index === 0 ? 0 : index + 1);
  const empty = `|${'  |'.repeat(width)}`;
  const isHeader = row === 0;

  if (action === 'rowBelow') {
    lines.splice(lineOf(row + 1), 0, empty);
    return { text: lines.join('\n'), row: row + 1, column };
  }
  if (action === 'rowAbove' || action === 'deleteRow') {
    if (isHeader) return null;
    if (action === 'rowAbove') lines.splice(lineOf(row), 0, empty);
    else lines.splice(lineOf(row), 1);
    return { text: lines.join('\n'), row: action === 'rowAbove' ? row : Math.min(row, table.rows.length - 2), column };
  }

  const rule = splitRow(lines[1], 0).map(({ from, to }) => lines[1].slice(from, to));
  if (action === 'alignLeft' || action === 'alignCenter' || action === 'alignRight') {
    const { from, to } = splitRow(lines[1], 0)[column];
    const dashes = rule[column].replace(/:/g, '');
    const next = action === 'alignLeft' ? dashes : `${action === 'alignCenter' ? ':' : ''}${dashes}:`;
    lines[1] = lines[1].slice(0, from) + next + lines[1].slice(to);
    return { text: lines.join('\n'), row, column };
  }

  if (action === 'deleteColumn' && width === 1) return null;
  const at = action === 'columnRight' ? column + 1 : column;
  const change = (cells: string[], added: string): string => {
    if (action === 'deleteColumn') cells.splice(at, 1);
    else cells.splice(at, 0, added);
    return rowOf(cells);
  };
  const [header, ...body] = table.rows.map((cells) => change(cells.map(({ from, to }) => source.slice(from, to)), ''));
  return { text: [header, change(rule, '---'), ...body].join('\n'), row, column: Math.min(at, width - (action === 'deleteColumn' ? 2 : 0)) };
}

export type CellMark = 'strong' | 'em' | 'strike' | 'code' | 'link';

export interface CellPart {
  text: string;
  marks: CellMark[];
  /** The inside of [[...]] when the part is a wiki link. */
  wikiLink?: string;
  /** Set on a formula; the text has its signs. */
  math?: { tex: string; isDisplay: boolean };
  /** Set on what a search found. */
  found?: 'match' | 'active';
}

export interface FoundRange {
  from: number;
  to: number;
  isActive: boolean;
}

const MARKS: Record<string, CellMark> = {
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  Strikethrough: 'strike',
  InlineCode: 'code',
  Link: 'link',
};
const SIGNS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark', 'URL', 'LinkTitle']);
const BREAK = /<br\s*\/?>/gi;
const cellParser = markdown({ base: markdownLanguage, extensions: mathSyntax }).language.parser;
// Makes any text a paragraph: a cell takes no headings or lists
const PARAGRAPH = '. ';

/** What a cell shows, as runs of text. `found` counts in the cell as it is written. */
export function cellParts(cell: string, found: FoundRange[] = []): CellPart[] {
  const source = PARAGRAPH + cell.replace(/\\\|/g, '|');
  const marks: CellMark[][] = Array.from({ length: source.length }, () => []);
  const hidden = new Set<number>();
  const breaks = new Set<number>();
  const hide = (from: number, to: number): void => {
    for (let i = from; i < to; i++) hidden.add(i);
  };
  hide(0, PARAGRAPH.length);

  const formulas = new Map<number, Signs>();
  cellParser.parse(source).iterate({
    enter: ({ name, from, to, node }) => {
      // [a] alone is not a link
      const mark = name === 'Link' && !node.getChild('URL') ? undefined : MARKS[name];
      if (mark) for (let i = from; i < to; i++) marks[i].push(mark);
      else if (name === 'Math') {
        const math = mathAt(source, from);
        const lineBreaks = [...source.slice(from, to).matchAll(BREAK)];
        if (math && (math.isDisplay || lineBreaks.length === 0)) {
          formulas.set(from, { ...math, tex: math.tex.replace(BREAK, '\n').trim() });
        } else {
          for (const { 0: tag, index } of lineBreaks) {
            breaks.add(from + index);
            hide(from + index + 1, from + index + tag.length);
          }
        }
      } else if (name === 'Escape') hidden.add(from);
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

  const findMarks: CellPart['found'][] = [];
  const placeOf = (at: number): number => PARAGRAPH.length + cell.slice(0, at).replace(/\\\|/g, '|').length;
  for (const { from, to, isActive } of found) {
    for (let i = placeOf(from); i < placeOf(to); i++) findMarks[i] = isActive ? 'active' : 'match';
  }
  const foundIn = (from: number, to: number): CellPart['found'] => {
    const inside = findMarks.slice(from, to);
    return inside.find((one) => one === 'active') ?? inside.find(Boolean);
  };
  const withFound = (part: CellPart, mark: CellPart['found']): CellPart => (mark ? { ...part, found: mark } : part);

  const parts: CellPart[] = [];
  for (let i = 0; i < source.length; i++) {
    const link = links.get(i);
    const formula = formulas.get(i);
    if (link) {
      parts.push(withFound({ text: wikiLinkLabel(link[1]), marks: marks[i], wikiLink: link[1] }, foundIn(i, i + link[0].length)));
      i += link[0].length - 1;
    } else if (formula) {
      const { to, tex, isDisplay } = formula;
      parts.push(withFound({ text: source.slice(i, to), marks: marks[i], math: { tex, isDisplay } }, foundIn(i, to)));
      i = to - 1;
    } else if (breaks.has(i)) {
      parts.push({ text: '\n', marks: [] });
    } else if (!hidden.has(i)) {
      const last = parts[parts.length - 1];
      const isSame = last && last.wikiLink === undefined && !last.math && last.text !== '\n' && last.marks.join() === marks[i].join() && last.found === findMarks[i];
      if (isSame) last.text += source[i];
      else parts.push(withFound({ text: source[i], marks: marks[i] }, findMarks[i]));
    }
  }
  return parts;
}
