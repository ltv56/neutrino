import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';
import { toggleMarkup } from './formatKeymap';

const run = (doc: string, ranges: Array<[number, number]>, marker: string): EditorState => {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h))),
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  let next = state;
  const handled = toggleMarkup(marker)({
    state,
    dispatch: (tr: Transaction) => {
      next = tr.state;
    },
  });
  expect(handled).toBe(true);
  return next;
};

describe('toggleMarkup', () => {
  it('wraps the selection and keeps it selected', () => {
    const s = run('hello world', [[0, 5]], '**');
    expect(s.doc.toString()).toBe('**hello** world');
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe('hello');
  });

  it('unwraps a selection that is already wrapped', () => {
    const s = run('**hello** world', [[2, 7]], '**');
    expect(s.doc.toString()).toBe('hello world');
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe('hello');
  });

  it('unwraps when the markers are inside the selection', () => {
    const s = run('**hello** world', [[0, 9]], '**');
    expect(s.doc.toString()).toBe('hello world');
  });

  it('inserts a marker pair with the cursor between them', () => {
    const s = run('ab', [[1, 1]], '*');
    expect(s.doc.toString()).toBe('a**b');
    expect(s.selection.main.head).toBe(2);
  });

  it('handles several selections', () => {
    const s = run('one two', [[0, 3], [4, 7]], '*');
    expect(s.doc.toString()).toBe('*one* *two*');
  });
});
