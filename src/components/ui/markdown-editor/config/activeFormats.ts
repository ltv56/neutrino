import type { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';

export type Format = 'bold' | 'italic' | 'strike' | 'code' | 'link' | 'wikilink';

const NODE_FORMATS: Record<string, Format> = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  InlineCode: 'code',
  Link: 'link',
};

const WIKILINK = /\[\[[^\]]*\]\]/g;

// Formats that wrap the whole main selection, for the bubble's pressed state.
export function activeFormats(state: EditorState): Set<Format> {
  const { from, to } = state.selection.main;
  const found = new Set<Format>();

  for (let node: { name: string; from: number; to: number; parent: unknown } | null = syntaxTree(state).resolveInner(from, 1); node; ) {
    const format = NODE_FORMATS[node.name];
    if (format && node.from <= from && node.to >= to) found.add(format);
    node = node.parent as typeof node;
  }

  const line = state.doc.lineAt(from);
  if (to <= line.to) {
    for (const match of line.text.matchAll(WIKILINK)) {
      const start = line.from + match.index;
      if (start <= from && start + match[0].length >= to) {
        found.add('wikilink');
        // The markdown parser reads [[x]] as a reference link too.
        found.delete('link');
      }
    }
  }
  return found;
}
