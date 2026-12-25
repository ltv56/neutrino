import type { MarkdownConfig } from '@lezer/markdown';
import { nextFence } from './exportMarkdown';

export interface NoteMath {
  /** With the signs; a block takes its whole lines. */
  from: number;
  to: number;
  tex: string;
  /** Written with $$. */
  isDisplay: boolean;
  /** Alone on its lines. */
  isBlock: boolean;
}

export interface Signs {
  to: number;
  tex: string;
  isDisplay: boolean;
}

const isSpace = (char: string | undefined): boolean => char === undefined || /\s/.test(char);

/** The formula that starts at a $, by the rules of pandoc: "$20 and $30" is not one. The text must not run past an empty line. */
export function mathAt(text: string, start: number): Signs | null {
  const isDisplay = text[start + 1] === '$';
  const open = start + (isDisplay ? 2 : 1);
  if (!isDisplay && isSpace(text[open])) return null;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      if (!isDisplay && text[i] === '\n') return null;
    } else if (!isDisplay && text[i] === '\n') return null;
    else if (text[i] === '$' && (!isDisplay || text[i + 1] === '$')) {
      const tex = text.slice(open, i);
      if (tex.trim() === '') return null;
      if (!isDisplay && (isSpace(text[i - 1]) || /\d/.test(text[i + 1] ?? ''))) return null;
      return { to: i + (isDisplay ? 2 : 1), tex: tex.trim(), isDisplay };
    }
  }
  return null;
}

/** Past code, a wiki link or an address that starts here, or the same place. */
function skip(text: string, at: number, loneTicks: Set<number>): number {
  if (text[at] === '`') {
    const run = /^`+/.exec(text.slice(at, at + 64))?.[0].length ?? 1;
    if (!loneTicks.has(run)) {
      for (const { 0: ticks, index } of text.slice(at + run).matchAll(/`+/g)) {
        if (ticks.length === run) return at + run + index + run;
      }
      loneTicks.add(run);
    }
    return at + run;
  }
  const isLink = text.startsWith('[[', at);
  if (!isLink && !text.startsWith('](', at)) return at;
  const lineEnd = text.indexOf('\n', at);
  const end = text.indexOf(isLink ? ']]' : ')', at + 2);
  return end === -1 || (lineEnd !== -1 && end > lineEnd) ? at + 2 : end + (isLink ? 2 : 1);
}

function findInParagraph(text: string, offset: number): NoteMath[] {
  const found: NoteMath[] = [];
  const loneTicks = new Set<number>();
  // Without a second $$ further on, no later one can open a formula either
  let hasDisplay = true;
  let lineStart = 0;
  let lineEnd = -1;
  // Moves on with the search: looking back for every formula is slow in a long line
  const goToLine = (at: number): void => {
    while (lineEnd < at) {
      lineStart = lineEnd + 1;
      const next = text.indexOf('\n', lineStart);
      lineEnd = next === -1 ? text.length : next;
    }
  };
  for (let i = 0; i < text.length; ) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] !== '$') {
      i = Math.max(i + 1, skip(text, i, loneTicks));
      continue;
    }
    const isDouble = text[i + 1] === '$';
    const math = isDouble && !hasDisplay ? null : mathAt(text, i);
    if (!math) {
      if (isDouble) hasDisplay = text.indexOf('$$', i + 2) !== -1;
      i += isDouble ? 2 : 1;
      continue;
    }
    goToLine(i);
    const from = lineStart;
    const before = math.isDisplay ? text.slice(from, i) : '';
    goToLine(math.to);
    const isBlock = math.isDisplay && before.trim() === '' && text.slice(math.to, lineEnd).trim() === '';
    // In a quote every line of the formula starts with a mark of its own
    const tex = /^\s*>/.test(before) ? text.slice(i + 2, math.to - 2).replace(/\n[ \t]*>[ \t]?/g, '\n').trim() : math.tex;
    found.push({
      from: offset + (isBlock ? from : i),
      to: offset + (isBlock ? lineEnd : math.to),
      tex,
      isDisplay: math.isDisplay,
      isBlock,
    });
    i = math.to;
  }
  return found;
}

/**
 * The formulas of a note: $...$ on one line, $$...$$ over lines without an empty one between.
 * None is in or runs through the lines set apart, given in order.
 */
export function findMath(text: string, apart: { from: number; to: number }[] = []): NoteMath[] {
  if (!text.includes('$')) return [];
  const found: NoteMath[] = [];
  let fence: string | null = null;
  let start = 0;
  let offset = 0;
  let nextApart = 0;
  const close = (end: number): void => {
    if (end > start) found.push(...findInParagraph(text.slice(start, end), start));
  };
  for (const line of text.split('\n')) {
    const wasOpen = fence !== null;
    fence = nextFence(fence, line);
    const next = offset + line.length + 1;
    while (nextApart < apart.length && apart[nextApart].to < offset) nextApart++;
    const isApart = nextApart < apart.length && apart[nextApart].from < next;
    if (isApart || wasOpen || fence !== null || line.trim() === '') {
      close(offset - 1);
      start = next;
    }
    offset = next;
  }
  close(text.length);
  return found;
}

/** Keeps Markdown out of formulas: without it the stars of "$x^*$ and $y^*$" would make the words between italic. */
export const mathSyntax: MarkdownConfig = {
  defineNodes: ['Math'],
  parseInline: [
    {
      name: 'Math',
      before: 'Escape',
      parse: (cx, next, pos) => {
        if (next !== 36) return -1;
        const math = mathAt(cx.slice(pos, cx.end), 0);
        return math ? cx.addElement(cx.elt('Math', pos, pos + math.to)) : -1;
      },
    },
  ],
};
