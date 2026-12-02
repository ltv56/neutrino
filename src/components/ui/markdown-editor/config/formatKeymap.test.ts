import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type StateCommand, type Transaction } from '@codemirror/state';
import { toggleMarkup, wrapLink, wrapWikiLink } from './formatKeymap';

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

const runCmd = (cmd: StateCommand, doc: string, from: number, to: number): EditorState => {
  const state = EditorState.create({ doc, selection: EditorSelection.single(from, to) });
  let next = state;
  expect(cmd({ state, dispatch: (tr: Transaction) => { next = tr.state; } })).toBe(true);
  return next;
};
const selected = (s: EditorState): string => s.sliceDoc(s.selection.main.from, s.selection.main.to);

describe('wrapWikiLink', () => {
  it('wraps the selection in [[ ]] and keeps it selected', () => {
    const s = runCmd(wrapWikiLink, 'see Masked LM now', 4, 13);
    expect(s.doc.toString()).toBe('see [[Masked LM]] now');
    expect(selected(s)).toBe('Masked LM');
  });

  it('unwraps a selection that is already a wiki link', () => {
    const s = runCmd(wrapWikiLink, 'see [[Masked LM]] now', 6, 15);
    expect(s.doc.toString()).toBe('see Masked LM now');
  });
});

describe('wrapLink', () => {
  it('turns the selection into link text and selects the url placeholder', () => {
    const s = runCmd(wrapLink, 'read this now', 5, 9);
    expect(s.doc.toString()).toBe('read [this](url) now');
    expect(selected(s)).toBe('url');
  });
});
