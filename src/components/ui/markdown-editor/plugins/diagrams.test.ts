import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { diagramField } from './diagrams';
import { setNoteFocus } from './drawnText';
import { findField, seekMatch, setSearch } from './findMatches';

const block = '```mermaid\nflowchart LR\n  A --> B\n```';
const doc = `Top\n${block}\nMiddle\n\`\`\`mermaid\npie\n\`\`\``;
const start = doc.indexOf('```');

const drawn = (state: EditorState): string[] => {
  const found: string[] = [];
  for (const cursor = state.field(diagramField).decorations.iter(); cursor.value; cursor.next()) {
    if (cursor.to > cursor.from) found.push(state.sliceDoc(cursor.from, cursor.to));
  }
  return found;
};

const stateAt = (anchor: number, head = anchor, isEditable = true): EditorState =>
  EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [diagramField, findField, EditorView.editable.of(isEditable)],
  }).update({ effects: setNoteFocus.of(true) }).state;

describe('diagramField', () => {
  it('draws every diagram the cursor is not in', () => {
    expect(drawn(stateAt(0))).toEqual([block, '```mermaid\npie\n```']);
    expect(drawn(stateAt(start + 15))).toEqual(['```mermaid\npie\n```']);
    expect(drawn(stateAt(0, doc.length))).toHaveLength(2);
  });

  it('draws all while reading or before the note was used', () => {
    expect(drawn(stateAt(start + 15, start + 15, false))).toHaveLength(2);
    expect(drawn(EditorState.create({ doc: block, extensions: [diagramField] }))).toEqual([block]);
  });

  it('shows the source a search has reached', () => {
    const found = stateAt(0).update({ effects: [setSearch.of({ query: 'pie', isReplacing: false }), seekMatch.of(0)] }).state;
    expect(drawn(found)).toEqual([block]);
  });

  it('turns back into code while a fence is missing', () => {
    const state = stateAt(0);
    expect(drawn(state.update({ changes: { from: doc.length - 3, to: doc.length } }).state)).toEqual([block]);
  });
});
