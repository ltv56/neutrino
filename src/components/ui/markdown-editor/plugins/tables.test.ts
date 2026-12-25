import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { findField, setSearch } from './findMatches';
import { afterTable, isInTable, setCell, showAsText, tableField } from './tables';

const doc = 'Above\n\n| a | b | c |\n| - | - | - |\n| one | two | three |\n| short |\n\nBelow';
const stateAt = (pos: number): EditorState => EditorState.create({ doc, selection: { anchor: pos }, extensions: [tableField, findField] });
const placeOf = (state: EditorState): [number, number] | null => {
  const { cell } = state.field(tableField);
  return cell && [cell.row, cell.column];
};

describe('tableField', () => {
  it('knows the cell the cursor is in, or the nearest one', () => {
    expect(placeOf(stateAt(doc.indexOf('two') + 1))).toEqual([1, 1]);
    expect(placeOf(stateAt(doc.indexOf('| a')))).toEqual([0, 0]);
    expect(placeOf(stateAt(doc.indexOf('Below')))).toBeNull();
  });

  it('tells apart the cells a short row leaves out, and keeps it while typing elsewhere', () => {
    const end = doc.indexOf('| short |') + 9;
    let state = stateAt(0).update({ selection: { anchor: end }, effects: setCell.of({ row: 2, column: 2 }) }).state;
    expect(placeOf(state)).toEqual([2, 2]);
    state = state.update({ changes: { from: 0, insert: 'More ' } }).state;
    expect(placeOf(state)).toEqual([2, 2]);
  });

  it('has no cell for a selection, or while a search shows the table as text', () => {
    const at = doc.indexOf('two');
    expect(placeOf(stateAt(0).update({ selection: { anchor: at, head: at + 2 } }).state)).toBeNull();
    const searching = stateAt(at).update({ effects: setSearch.of({ query: 'two', isReplacing: false }) }).state;
    expect(placeOf(searching)).toBeNull();
    expect(searching.field(tableField).open).toBe(0);
  });

  it('gives a block a place outside the table', () => {
    const state = stateAt(0);
    expect(afterTable(state, doc.indexOf('two'))).toBe(doc.indexOf('| short |') + 9);
    expect(afterTable(state, 3)).toBe(3);
    expect(isInTable(state, doc.indexOf('two'))).toBe(true);
    expect(isInTable(state, 3)).toBe(false);
  });
});

describe('a table shown as text', () => {
  const typed = (state: EditorState, insert: string, userEvent = 'input.type'): EditorState => {
    const { head } = state.selection.main;
    return state.update({ changes: { from: head, insert }, selection: { anchor: head + insert.length }, userEvent }).state;
  };
  const isOpen = (state: EditorState): boolean => state.field(tableField).open !== -1;
  const written = (): EditorState => EditorState.create({ doc: '| a | b |\n\nend', selection: { anchor: 10 }, extensions: [tableField, findField] });

  it('stays text while it is typed by hand, until the cursor leaves', () => {
    let state = written();
    for (const letter of '|---|---|') state = typed(state, letter);
    expect(isOpen(state)).toBe(true);
    expect(state.sliceDoc(10, 19)).toBe('|---|---|');
    state = state.update({ selection: { anchor: state.doc.length } }).state;
    expect(isOpen(state)).toBe(false);
  });

  it('is drawn at once when pasted or chosen from the menu', () => {
    for (const event of ['input.paste', 'input.complete']) {
      const state = typed(written(), '|---|---|', event);
      expect(isOpen(state)).toBe(false);
      expect(placeOf(state)).not.toBeNull();
    }
  });

  it('opens and closes when asked', () => {
    let state = stateAt(doc.indexOf('two')).update({ effects: showAsText.of(true) }).state;
    expect(isOpen(state)).toBe(true);
    state = typed(state, 'x');
    expect(isOpen(state)).toBe(true);
    expect(isOpen(state.update({ effects: showAsText.of(false) }).state)).toBe(false);
  });
});
