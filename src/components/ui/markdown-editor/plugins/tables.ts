import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { findTables, type NoteTable } from '@/lib/markdownTable';
import { TableWidget } from '../widgets/TableWidget';
import { findField } from './findMatches';

const setFocused = StateEffect.define<boolean>();

interface Tables {
  tables: NoteTable[];
  isFocused: boolean;
  /** The table shown as text, -1 for none. */
  open: number;
  decorations: DecorationSet;
}

function openTable(state: EditorState, tables: NoteTable[], isFocused: boolean): number {
  const isEditing = isFocused && state.facet(EditorView.editable);
  // A match inside a drawn table could not be seen
  if (!isEditing && !state.field(findField, false)) return -1;
  const { head } = state.selection.main;
  return tables.findIndex(({ from, to }) => head >= from && head <= to);
}

function draw(state: EditorState, tables: NoteTable[], open: number): DecorationSet {
  const drawn = tables.filter((_, i) => i !== open);
  return Decoration.set(
    drawn.map(({ from, to }) => Decoration.replace({ widget: new TableWidget(state.sliceDoc(from, to)), block: true }).range(from, to))
  );
}

// A field, not a view plugin: only a field may replace whole lines
const tableField = StateField.define<Tables>({
  create(state) {
    const tables = findTables(state.doc.toString());
    const open = openTable(state, tables, false);
    return { tables, isFocused: false, open, decorations: draw(state, tables, open) };
  },
  update(value, tr) {
    const isFocused = tr.effects.reduce((last, effect) => (effect.is(setFocused) ? effect.value : last), value.isFocused);
    const tables = tr.docChanged ? findTables(tr.newDoc.toString()) : value.tables;
    const open = openTable(tr.state, tables, isFocused);
    if (!tr.docChanged && open === value.open) return isFocused === value.isFocused ? value : { ...value, isFocused };
    return { tables, isFocused, open, decorations: draw(tr.state, tables, open) };
  },
  provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
});

export const noteTables: Extension = [tableField, EditorView.focusChangeEffect.of((_, isFocused) => setFocused.of(isFocused))];
