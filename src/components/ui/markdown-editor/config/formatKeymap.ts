import { EditorSelection, type ChangeSpec, type EditorState, type StateCommand } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

export type InlineFormat = 'bold' | 'italic' | 'strike' | 'code';
export type LinePrefixKind = 'bullet' | 'ordered' | 'task' | 'quote';

const MARKERS: Record<InlineFormat, string> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  code: '`',
};

const MARKER_TO_FORMAT: Record<string, InlineFormat> = {
  '**': 'bold',
  '*': 'italic',
  '~~': 'strike',
  '`': 'code',
};

const NODE_TO_FORMAT: Record<string, InlineFormat> = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  InlineCode: 'code',
};

const DELIMITER_MARK_NODES = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);

interface CharEntry {
  ch: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  rawPos: number;
}

function sameStyle(a: CharEntry, b: CharEntry): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strike === b.strike &&
    a.code === b.code
  );
}

function wrapStyle(style: Pick<CharEntry, 'bold' | 'italic' | 'strike' | 'code'>): {
  prefix: string;
  suffix: string;
} {
  let prefix = '';
  let suffix = '';
  if (style.bold && style.italic) {
    prefix += '***';
    suffix = '***' + suffix;
  } else if (style.bold) {
    prefix += '**';
    suffix = '**' + suffix;
  } else if (style.italic) {
    prefix += '*';
    suffix = '*' + suffix;
  }
  if (style.strike) {
    prefix += '~~';
    suffix = '~~' + suffix;
  }
  if (style.code) {
    prefix += '`';
    suffix = '`' + suffix;
  }
  return { prefix, suffix };
}

function serializeRuns(
  chars: CharEntry[],
  selStartIdx: number,
  selEndIdx: number
): { insert: string; relFrom: number; relTo: number } {
  const normalized = chars.map((c) => ({ ...c }));

  // Push leading/trailing spaces outside non-code emphasis markers so CommonMark renders them.
  let runStart = 0;
  while (runStart < normalized.length) {
    let runEnd = runStart + 1;
    while (runEnd < normalized.length && sameStyle(normalized[runStart], normalized[runEnd])) {
      runEnd++;
    }
    const sample = normalized[runStart];
    if ((sample.bold || sample.italic || sample.strike) && !sample.code) {
      let left = runStart;
      while (left < runEnd && /\s/.test(normalized[left].ch)) {
        normalized[left].bold = false;
        normalized[left].italic = false;
        normalized[left].strike = false;
        left++;
      }
      let right = runEnd - 1;
      while (right >= left && /\s/.test(normalized[right].ch)) {
        normalized[right].bold = false;
        normalized[right].italic = false;
        normalized[right].strike = false;
        right--;
      }
    }
    runStart = runEnd;
  }

  let out = '';
  const charOutPositions: number[] = new Array(normalized.length);
  let i = 0;
  while (i < normalized.length) {
    let j = i + 1;
    while (j < normalized.length && sameStyle(normalized[i], normalized[j])) {
      j++;
    }
    const { prefix, suffix } = wrapStyle(normalized[i]);
    out += prefix;
    for (let k = i; k < j; k++) {
      charOutPositions[k] = out.length;
      out += normalized[k].ch;
    }
    out += suffix;
    i = j;
  }

  const relFrom = selStartIdx < normalized.length ? charOutPositions[selStartIdx] : out.length;
  const relTo =
    selEndIdx > 0 && selEndIdx <= normalized.length
      ? charOutPositions[selEndIdx - 1] + 1
      : relFrom;

  return { insert: out, relFrom, relTo };
}

interface LineEdit {
  from: number;
  to: number;
  insert: string;
  selOffsetFrom: number;
  selOffsetTo: number;
}

function buildInlineLineEdit(
  state: EditorState,
  segFrom: number,
  segTo: number,
  format: InlineFormat
): LineEdit | null {
  const line = state.doc.lineAt(segFrom);
  let selFrom = segFrom;
  let selTo = segTo;

  // Trim leading/trailing whitespace so markers hug the words.
  while (selFrom < selTo && /\s/.test(state.sliceDoc(selFrom, selFrom + 1))) selFrom++;
  while (selTo > selFrom && /\s/.test(state.sliceDoc(selTo - 1, selTo))) selTo--;
  if (selFrom >= selTo) return null;

  const tree = syntaxTree(state);

  // Keep [[wikilink]] spans atomic so inline formatting wraps outside [[...]], never inside.
  const wikiRegex = /\[\[[^[\]\n]+\]\]/g;
  let wikiMatch: RegExpExecArray | null;
  while ((wikiMatch = wikiRegex.exec(line.text)) !== null) {
    const wlFrom = line.from + wikiMatch.index;
    const wlTo = wlFrom + wikiMatch[0].length;
    if (wlTo > selFrom && wlFrom < selTo) {
      if (wlFrom < selFrom) selFrom = wlFrom;
      if (wlTo > selTo) selTo = wlTo;
    }
  }

  // Keep InlineCode spans atomic when applying non-code formatting so code spans are never split.
  if (format !== 'code') {
    tree.iterate({
      from: Math.max(line.from, selFrom),
      to: Math.min(line.to, selTo),
      enter: (node) => {
        if (node.name !== 'InlineCode') return;
        if (node.from < line.from || node.to > line.to) return;
        if (node.to > selFrom && node.from < selTo) {
          if (node.from < selFrom) selFrom = node.from;
          if (node.to > selTo) selTo = node.to;
        }
      },
    });
  }

  // Expand [editFrom, editTo] only to cover inline style AST nodes intersecting [selFrom, selTo] on this line.
  let editFrom = selFrom;
  let editTo = selTo;
  let expanded = true;
  while (expanded) {
    expanded = false;
    tree.iterate({
      from: Math.max(line.from, editFrom),
      to: Math.min(line.to, editTo),
      enter: (node) => {
        if (!NODE_TO_FORMAT[node.name]) return;
        if (node.from < line.from || node.to > line.to) return;
        if (node.to > editFrom && node.from < editTo) {
          if (node.from < editFrom) {
            editFrom = node.from;
            expanded = true;
          }
          if (node.to > editTo) {
            editTo = node.to;
            expanded = true;
          }
        }
      },
    });
  }

  const spanLen = editTo - editFrom;
  const isMark = new Uint8Array(spanLen);
  const hasBold = new Uint8Array(spanLen);
  const hasItalic = new Uint8Array(spanLen);
  const hasStrike = new Uint8Array(spanLen);
  const hasCode = new Uint8Array(spanLen);

  tree.iterate({
    from: editFrom,
    to: editTo,
    enter: (node) => {
      if (node.from < editFrom || node.to > editTo) return;
      if (DELIMITER_MARK_NODES.has(node.name)) {
        const parentName = node.node.parent?.name;
        if (parentName && NODE_TO_FORMAT[parentName]) {
          for (let p = node.from; p < node.to; p++) {
            isMark[p - editFrom] = 1;
          }
        }
        return;
      }
      const fmt = NODE_TO_FORMAT[node.name];
      if (!fmt) return;
      const target =
        fmt === 'bold' ? hasBold : fmt === 'italic' ? hasItalic : fmt === 'strike' ? hasStrike : hasCode;
      for (let p = node.from; p < node.to; p++) {
        target[p - editFrom] = 1;
      }
    },
  });

  const rawSlice = state.sliceDoc(editFrom, editTo);
  const chars: CharEntry[] = [];
  for (let i = 0; i < spanLen; i++) {
    if (isMark[i]) continue;
    chars.push({
      ch: rawSlice[i],
      bold: hasBold[i] === 1,
      italic: hasItalic[i] === 1,
      strike: hasStrike[i] === 1,
      code: hasCode[i] === 1,
      rawPos: editFrom + i,
    });
  }

  if (chars.length === 0) return null;

  let visFrom = chars.findIndex((c) => c.rawPos >= selFrom);
  if (visFrom === -1) visFrom = chars.length;
  let visTo = chars.length;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i].rawPos >= selTo) {
      visTo = i;
      break;
    }
  }
  while (visFrom < visTo && /\s/.test(chars[visFrom].ch)) visFrom++;
  while (visTo > visFrom && /\s/.test(chars[visTo - 1].ch)) visTo--;
  if (visFrom >= visTo) return null;

  let allHaveFormat = true;
  for (let i = visFrom; i < visTo; i++) {
    if (!/\s/.test(chars[i].ch) && !chars[i][format]) {
      allHaveFormat = false;
      break;
    }
  }

  const nextValue = !allHaveFormat;
  for (let i = visFrom; i < visTo; i++) {
    if (format === 'code' || !/\s/.test(chars[i].ch)) {
      chars[i][format] = nextValue;
    } else {
      chars[i][format] = nextValue;
    }
  }

  const serialized = serializeRuns(chars, visFrom, visTo);
  return {
    from: editFrom,
    to: editTo,
    insert: serialized.insert,
    selOffsetFrom: serialized.relFrom,
    selOffsetTo: serialized.relTo,
  };
}

function runInlineFormat(format: InlineFormat): StateCommand {
  const marker = MARKERS[format];
  return ({ state, dispatch }) => {
    const tr = state.changeByRange((range) => {
      const { from, to } = range;
      if (from === to) {
        const before = state.sliceDoc(Math.max(0, from - marker.length), from);
        const after = state.sliceDoc(from, Math.min(state.doc.length, from + marker.length));
        if (before === marker && after === marker) {
          return {
            changes: { from: from - marker.length, to: from + marker.length, insert: '' },
            range: EditorSelection.cursor(from - marker.length),
          };
        }
        return {
          changes: { from, insert: marker + marker },
          range: EditorSelection.cursor(from + marker.length),
        };
      }

      const startLine = state.doc.lineAt(from).number;
      const endLine = state.doc.lineAt(to).number;
      const changes: ChangeSpec[] = [];
      let totalDelta = 0;
      let newFrom = from;
      let newTo = to;
      let hasEdit = false;

      for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
        const line = state.doc.line(lineNo);
        if (line.text.trim().length === 0) continue;
        const segFrom = Math.max(line.from, from);
        const segTo = Math.min(line.to, to);
        if (segFrom >= segTo) continue;

        const edit = buildInlineLineEdit(state, segFrom, segTo, format);
        if (!edit) continue;

        changes.push({ from: edit.from, to: edit.to, insert: edit.insert });
        const shiftedFrom = edit.from + totalDelta + edit.selOffsetFrom;
        const shiftedTo = edit.from + totalDelta + edit.selOffsetTo;
        if (!hasEdit) {
          newFrom = shiftedFrom;
          hasEdit = true;
        }
        newTo = shiftedTo;
        totalDelta += edit.insert.length - (edit.to - edit.from);
      }

      if (!hasEdit) return { range };
      return {
        changes,
        range: EditorSelection.range(newFrom, newTo),
      };
    });

    dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };
}

const toggleWrap =
  (open: string, close: string): StateCommand =>
  ({ state, dispatch }) => {
    const tr = state.changeByRange((range) => {
      const { from, to } = range;
      if (from === to) {
        return {
          changes: { from, insert: open + close },
          range: EditorSelection.cursor(from + open.length),
        };
      }
      const outside =
        state.sliceDoc(from - open.length, from) === open &&
        state.sliceDoc(to, to + close.length) === close;
      if (outside) {
        return {
          changes: [
            { from: from - open.length, to: from },
            { from: to, to: to + close.length },
          ],
          range: EditorSelection.range(from - open.length, to - open.length),
        };
      }
      const text = state.sliceDoc(from, to);
      if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
        return {
          changes: [
            { from, to: from + open.length },
            { from: to - close.length, to },
          ],
          range: EditorSelection.range(from, to - open.length - close.length),
        };
      }
      return {
        changes: [
          { from, insert: open },
          { from: to, insert: close },
        ],
        range: EditorSelection.range(from + open.length, to + open.length),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };

export const toggleMarkup = (marker: string): StateCommand => {
  const format = MARKER_TO_FORMAT[marker];
  if (format) return runInlineFormat(format);
  return toggleWrap(marker, marker);
};

export const wrapWikiLink: StateCommand = toggleWrap('[[', ']]');

const URL_PLACEHOLDER = 'url';

export const wrapLink: StateCommand = ({ state, dispatch }) => {
  const tr = state.changeByRange((range) => {
    const { from, to } = range;
    const tree = syntaxTree(state);

    // Check if selection is inside (or equal to) an existing Lezer Link node.
    let linkNode: { from: number; to: number } | null = null;
    for (
      let node: { name: string; from: number; to: number; parent: unknown } | null = tree.resolveInner(from, 1);
      node;
      node = node.parent as typeof node
    ) {
      if (node.name === 'Link' && node.from <= from && node.to >= to) {
        linkNode = { from: node.from, to: node.to };
        break;
      }
    }

    if (linkNode) {
      const rawLink = state.sliceDoc(linkNode.from, linkNode.to);
      const match = rawLink.match(/^\[([^\]]*)\]\([^)]*\)$/);
      if (match) {
        const label = match[1];
        return {
          changes: { from: linkNode.from, to: linkNode.to, insert: label },
          range: EditorSelection.range(linkNode.from, linkNode.from + label.length),
        };
      }
    }

    const label = state.sliceDoc(from, to);
    const suffix = `](${URL_PLACEHOLDER})`;
    const urlFrom = to + 3;
    if (label.length === 0) {
      return {
        changes: { from, to, insert: `[link](${URL_PLACEHOLDER})` },
        range: EditorSelection.range(from + 7, from + 7 + URL_PLACEHOLDER.length),
      };
    }
    return {
      changes: [
        { from, insert: '[' },
        { from: to, insert: suffix },
      ],
      range: EditorSelection.range(urlFrom, urlFrom + URL_PLACEHOLDER.length),
    };
  });
  dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

export const applyHeadingLevel =
  (level: number): StateCommand =>
  ({ state, dispatch }) => {
    const clamped = Math.max(0, Math.min(6, level));
    const targetPrefix = clamped > 0 ? `${'#'.repeat(clamped)} ` : '';
    const { from, to } = state.selection.main;
    const startLine = state.doc.lineAt(from).number;
    const endLine = state.doc.lineAt(to).number;

    const changes: ChangeSpec[] = [];
    let firstDelta = 0;
    let totalDelta = 0;

    for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
      const line = state.doc.line(lineNo);
      const existing = line.text.match(/^#{1,6}\s+/);
      const existingLen = existing ? existing[0].length : 0;
      changes.push({ from: line.from, to: line.from + existingLen, insert: targetPrefix });
      const delta = targetPrefix.length - existingLen;
      if (lineNo === startLine) firstDelta = delta;
      totalDelta += delta;
    }

    const firstLineStart = state.doc.line(startLine).from;
    dispatch(
      state.update({
        changes,
        selection: EditorSelection.range(
          Math.max(firstLineStart, from + firstDelta),
          Math.max(firstLineStart, to + totalDelta)
        ),
        scrollIntoView: true,
        userEvent: 'input',
      })
    );
    return true;
  };

const ANY_LIST_OR_QUOTE_RE = /^(\s*)(?:(?:[-*+]\s+\[[ xX]\]\s+)|(?:[-*+]\s+)|(?:\d+\.\s+)|(?:>\s+))/;

function matchesPrefixKind(line: string, kind: LinePrefixKind): boolean {
  switch (kind) {
    case 'task':
      return /^\s*[-*+]\s+\[[ xX]\]\s+/.test(line);
    case 'bullet':
      return /^\s*[-*+]\s+/.test(line) && !/^\s*[-*+]\s+\[[ xX]\]\s+/.test(line);
    case 'ordered':
      return /^\s*\d+\.\s+/.test(line);
    case 'quote':
      return /^\s*>\s+/.test(line);
  }
}

export const applyLinePrefix =
  (kind: LinePrefixKind): StateCommand =>
  ({ state, dispatch }) => {
    const { from, to } = state.selection.main;
    const startLine = state.doc.lineAt(from).number;
    const endLine = state.doc.lineAt(to).number;

    const lines = [];
    for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
      lines.push(state.doc.line(lineNo));
    }

    const nonEmpty = lines.filter((l) => l.text.trim().length > 0);
    const allMatch = nonEmpty.length > 0 && nonEmpty.every((l) => matchesPrefixKind(l.text, kind));

    const changes: ChangeSpec[] = [];
    let orderNum = 1;
    let totalDelta = 0;

    for (const line of lines) {
      if (line.text.trim().length === 0) continue;
      const indentMatch = line.text.match(/^(\s*)/);
      const indentLen = indentMatch ? indentMatch[1].length : 0;
      const existingMatch = line.text.match(ANY_LIST_OR_QUOTE_RE);
      const existingPrefixLen = existingMatch ? existingMatch[0].length - indentLen : 0;

      let insert = '';
      if (!allMatch) {
        switch (kind) {
          case 'bullet':
            insert = '- ';
            break;
          case 'ordered':
            insert = `${orderNum++}. `;
            break;
          case 'task':
            insert = '- [ ] ';
            break;
          case 'quote':
            insert = '> ';
            break;
        }
      }

      changes.push({
        from: line.from + indentLen,
        to: line.from + indentLen + existingPrefixLen,
        insert,
      });
      totalDelta += insert.length - existingPrefixLen;
    }

    const blockStart = lines[0].from;
    const blockEnd = lines[lines.length - 1].to;
    dispatch(
      state.update({
        changes,
        selection:
          from === to
            ? EditorSelection.cursor(Math.max(blockStart, from + totalDelta))
            : EditorSelection.range(blockStart, blockEnd + totalDelta),
        scrollIntoView: true,
        userEvent: 'input',
      })
    );
    return true;
  };

export const formatKeymap: KeyBinding[] = [
  { key: 'Mod-b', run: toggleMarkup('**') },
  { key: 'Mod-i', run: toggleMarkup('*') },
];
