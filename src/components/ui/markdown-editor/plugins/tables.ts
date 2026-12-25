import { StateEffect, StateField, type EditorState, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { findTables, type CellPlace, type NoteTable } from '@/lib/markdownTable';
import { TableWidget } from '../widgets/TableWidget';
import { findField } from './findMatches';

export interface ActiveCell extends CellPlace {
  table: NoteTable;
}

/** Says which cell the cursor is in when its place alone cannot: cells a short row leaves out share one. */
export const setCell = StateEffect.define<CellPlace>();

/** Shows the table the cursor is in as text, until the cursor leaves it. */
export const showAsText = StateEffect.define<boolean>();

interface Tables {
  tables: NoteTable[];
  isText: boolean;
  /** The table shown as text, -1 for none. */
  open: number;
  /** The cell the cursor is in. */
  cell: ActiveCell | null;
  decorations: DecorationSet;
}

const tableAt = (tables: NoteTable[], pos: number): number => tables.findIndex(({ from, to }) => pos >= from && pos <= to);

const isTyped = (tr: Transaction): boolean =>
  (tr.isUserEvent('input') || tr.isUserEvent('delete')) && !tr.isUserEvent('input.paste') && !tr.isUserEvent('input.complete');

function isShownAsText(value: Tables, tr: Transaction, index: number): boolean {
  const asked = tr.effects.find((effect) => effect.is(showAsText));
  if (asked) return asked.value;
  if (index === -1) return false;
  // Lines typed by hand just became a table: the cursor must not jump into a cell halfway
  if (tr.docChanged && isTyped(tr) && !value.cell && !tr.effects.some((effect) => effect.is(setCell))) return true;
  return value.isText && (tr.docChanged || index === value.open);
}

function cellAt(state: EditorState, tables: NoteTable[], open: number, wanted: CellPlace | null): ActiveCell | null {
  const { head, empty } = state.selection.main;
  const index = tableAt(tables, head);
  if (!empty || index === -1 || index === open) return null;
  const table = tables[index];

  const asked = wanted && table.rows[wanted.row]?.[wanted.column];
  if (wanted && asked && head >= asked.from && head <= asked.to) return { table, row: wanted.row, column: wanted.column };

  let best: ActiveCell = { table, row: 0, column: 0 };
  let nearest = Infinity;
  table.rows.forEach((cells, row) =>
    cells.forEach(({ from, to }, column) => {
      const distance = Math.max(from - head, head - to, 0);
      if (distance < nearest) {
        nearest = distance;
        best = { table, row, column };
      }
    })
  );
  return best;
}

function draw(state: EditorState, tables: NoteTable[], open: number): DecorationSet {
  const search = state.field(findField, false);
  const found = (search?.matches ?? []).map(({ from, to }, i) => ({ from, to, isActive: i === search?.active }));
  const drawn = tables.filter((_, i) => i !== open);
  return Decoration.set(
    drawn.map(({ from, to }) => {
      const inTable = found
        .filter((match) => match.from >= from && match.to <= to)
        .map((match) => ({ from: match.from - from, to: match.to - from, isActive: match.isActive }));
      return Decoration.replace({ widget: new TableWidget(state.sliceDoc(from, to), inTable), block: true }).range(from, to);
    })
  );
}

// A field, not a view plugin: only a field may replace whole lines
export const tableField = StateField.define<Tables>({
  create(state) {
    const tables = findTables(state.doc.toString());
    return { tables, isText: false, open: -1, cell: cellAt(state, tables, -1, null), decorations: draw(state, tables, -1) };
  },
  update(value, tr) {
    const tables = tr.docChanged ? findTables(tr.newDoc.toString()) : value.tables;
    const index = tableAt(tables, tr.state.selection.main.head);
    const isText = isShownAsText(value, tr, index);
    const open = isText ? index : -1;
    const wanted = tr.effects.reduce<CellPlace | null>((last, effect) => (effect.is(setCell) ? effect.value : last), value.cell);
    const cell = cellAt(tr.state, tables, open, wanted);
    const isSameSearch = tr.state.field(findField, false) === tr.startState.field(findField, false);
    const isDrawn = !tr.docChanged && open === value.open && isSameSearch;
    return { tables, isText, open, cell, decorations: isDrawn ? value.decorations : draw(tr.state, tables, open) };
  },
  provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
});

export const isInTable = (state: EditorState, pos: number): boolean =>
  tableAt(state.field(tableField, false)?.tables ?? [], pos) !== -1;

/** The end of the table a place is in, or the place itself: a block put between cells would break the table. */
export function afterTable(state: EditorState, pos: number): number {
  const tables = state.field(tableField, false)?.tables ?? [];
  return tables[tableAt(tables, pos)]?.to ?? pos;
}
