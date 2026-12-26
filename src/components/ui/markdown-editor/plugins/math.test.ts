import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, showTooltip } from '@codemirror/view';
import { findField, seekMatch, setSearch } from './findMatches';
import { setNoteFocus } from './drawnText';
import { hideMathPopup, mathField } from './math';
import { tableField } from './tables';

const doc = 'Top $a$ and $b$\n\n$$\nc\n$$\n\n| $d$ | e |\n| - | - |\n| f | g |\n';
const block = doc.indexOf('$$');

const stateAt = (anchor: number, head = anchor, isEditable = true): EditorState =>
  EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [tableField, mathField, EditorView.editable.of(isEditable)],
  }).update({ effects: setNoteFocus.of(true) }).state;

const drawn = (state: EditorState): string[] => {
  const found: string[] = [];
  const { decorations } = state.field(mathField);
  for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
    if (cursor.to > cursor.from && cursor.value.spec.widget) found.push(state.sliceDoc(cursor.from, cursor.to));
  }
  return found;
};

describe('mathField', () => {
  it('draws every formula outside tables', () => {
    expect(drawn(stateAt(0))).toEqual(['$a$', '$b$', '$$\nc\n$$']);
  });

  it('does not pair a sign beside a table with one inside it', () => {
    const text = 'In $$:\n| a |\n| - |\n| $$ |\n$$ or $x$';
    expect(drawn(EditorState.create({ doc: text, extensions: [tableField, mathField] }))).toEqual(['$x$']);
  });

  it('shows the text of the formula the cursor is in or beside', () => {
    expect(drawn(stateAt(4))).toEqual(['$b$', '$$\nc\n$$']);
    expect(drawn(stateAt(7))).toEqual(['$b$', '$$\nc\n$$']);
    expect(drawn(stateAt(block + 3))).toEqual(['$a$', '$b$']);
  });

  it('opens for a selection inside one formula, not for one that passes over it', () => {
    expect(drawn(stateAt(block, block + 4))).toEqual(['$a$', '$b$']);
    expect(drawn(stateAt(0, 6))).toHaveLength(3);
  });

  it('draws all while reading or before the note was used', () => {
    expect(drawn(stateAt(5, 5, false))).toHaveLength(3);
    expect(drawn(EditorState.create({ doc: '$a$', extensions: [mathField] }))).toEqual(['$a$']);
  });

  it('shows a popup for the open formula in a line, until Esc or another formula', () => {
    const popup = (state: EditorState): number | undefined => state.facet(showTooltip).find(Boolean)?.pos;
    const state = stateAt(5);
    expect(popup(state)).toBe(4);
    expect(popup(stateAt(block + 3))).toBeUndefined();
    expect(popup(stateAt(4, 6))).toBeUndefined();
    const hidden = state.update({ effects: hideMathPopup.of(null) }).state;
    expect(popup(hidden)).toBeUndefined();
    expect(popup(hidden.update({ selection: { anchor: 6 } }).state)).toBeUndefined();
    expect(popup(hidden.update({ selection: { anchor: 13 } }).state)).toBe(12);
  });

  it('stays open while a command is typed before the last sign', () => {
    const typed = stateAt(6).update({ changes: { from: 6, insert: '\\' }, selection: { anchor: 7 } }).state;
    expect(typed.field(mathField)).toMatchObject({ open: 0 });
    expect(typed.field(mathField).math[0]).toMatchObject({ from: 4, to: 8, tex: 'a\\' });
    expect(drawn(typed)).toEqual(['$b$', '$$\nc\n$$']);

    const next = typed.update({ changes: { from: 7, insert: 'b' }, selection: { anchor: 8 } }).state;
    expect(next.field(mathField).math[0]).toMatchObject({ from: 4, to: 9, tex: 'a\\b' });

    // "\\$" is a sign, not the end of a formula, once the cursor leaves
    const left = typed.update({ selection: { anchor: 0 } }).state;
    expect(drawn(left)).toEqual(['$b$', '$$\nc\n$$']);
    expect(left.field(mathField).open).toBe(-1);
  });

  it('follows edits', () => {
    const state = stateAt(0).update({ changes: { from: 0, insert: '$n$ ' }, selection: { anchor: doc.length } }).state;
    expect(drawn(state)).toEqual(['$n$', '$a$', '$b$', '$$\nc\n$$']);
  });

  it('shows the formula a search has reached as text, without a popup', () => {
    const search = (state: EditorState, query: string): EditorState =>
      state.update({ effects: [setSearch.of({ query, isReplacing: false }), seekMatch.of(0)] }).state;
    const base = EditorState.create({ doc: 'see $alpha$ and $b$', extensions: [mathField, findField] });
    const found = search(base, 'alpha');
    expect(drawn(found)).toEqual(['$b$']);
    expect(found.facet(showTooltip).find(Boolean)).toBeUndefined();
    expect(drawn(search(found, 'and'))).toEqual(['$alpha$', '$b$']);
    expect(drawn(found.update({ effects: setSearch.of(null) }).state)).toEqual(['$alpha$', '$b$']);
  });
});
