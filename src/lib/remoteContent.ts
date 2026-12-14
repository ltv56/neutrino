import { Transaction, type ChangeSpec, type EditorState, type TransactionSpec } from '@codemirror/state';
import diff from 'fast-diff';

/** Brings in text saved by another editor of the same note, outside this editor's undo history. */
export function remoteContent(state: EditorState, next: string): TransactionSpec | null {
  const current = state.doc.toString();
  // the editor keeps every line ending as \n
  const target = next.replace(/\r\n?/g, '\n');
  if (current === target) return null;

  // only the parts that differ, so the cursor and this editor's own undo steps keep their places
  const changes: ChangeSpec[] = [];
  let at = 0;
  for (const [op, text] of diff(current, target)) {
    if (op === diff.INSERT) {
      changes.push({ from: at, insert: text });
      continue;
    }
    if (op === diff.DELETE) changes.push({ from: at, to: at + text.length });
    at += text.length;
  }

  return { changes, annotations: [Transaction.addToHistory.of(false), Transaction.remote.of(true)] };
}
