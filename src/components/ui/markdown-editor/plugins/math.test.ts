import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { mathField, setMathFocus } from './math';
import { tableField } from './tables';

const doc = 'Top $a$ and $b$\n\n$$\nc\n$$\n\n| $d$ | e |\n| - | - |\n| f | g |\n';
const block = doc.indexOf('$$');

const stateAt = (anchor: number, head = anchor, isEditable = true): EditorState =>
  EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [tableField, mathField, EditorView.editable.of(isEditable)],
  }).update({ effects: setMathFocus.of(true) }).state;

const drawn = (state: EditorState): string[] => {
  const found: string[] = [];
  const { decorations } = state.field(mathField);
  for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
    if (cursor.value.spec.widget) found.push(state.sliceDoc(cursor.from, cursor.to));
  }
  return found;
};

describe('mathField', () => {
  it('draws every formula outside tables', () => {
    expect(drawn(stateAt(0))).toEqual(['$a$', '$b$', '$$\nc\n$$']);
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

  it('follows edits', () => {
    const state = stateAt(0).update({ changes: { from: 0, insert: '$n$ ' }, selection: { anchor: doc.length } }).state;
    expect(drawn(state)).toEqual(['$n$', '$a$', '$b$', '$$\nc\n$$']);
  });
});
