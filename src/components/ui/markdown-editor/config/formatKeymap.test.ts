import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type StateCommand, type Transaction } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import {
  applyHeadingLevel,
  applyLinePrefix,
  toggleMarkup,
  wrapLink,
  wrapWikiLink,
} from './formatKeymap';

const makeState = (doc: string, ranges: Array<[number, number]>): EditorState => {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h))),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdown({ base: markdownLanguage }),
    ],
  });
  ensureSyntaxTree(state, doc.length, 1000);
  return state;
};

const runWithTr = (
  cmd: StateCommand,
  doc: string,
  ranges: Array<[number, number]>
): { state: EditorState; tr: Transaction } => {
  const state = makeState(doc, ranges);
  let captured: Transaction | null = null;
  const handled = cmd({
    state,
    dispatch: (tr: Transaction) => {
      captured = tr;
    },
  });
  expect(handled).toBe(true);
  expect(captured).not.toBeNull();
  return { state: captured!.state, tr: captured! };
};

const run = (doc: string, ranges: Array<[number, number]>, marker: string): EditorState =>
  runWithTr(toggleMarkup(marker), doc, ranges).state;

const runCmd = (cmd: StateCommand, doc: string, from: number, to: number): EditorState =>
  runWithTr(cmd, doc, [[from, to]]).state;

const selected = (s: EditorState): string => s.sliceDoc(s.selection.main.from, s.selection.main.to);

describe('toggleMarkup (Lezer AST)', () => {
  it('wraps the selection and keeps it selected', () => {
    const s = run('hello world', [[0, 5]], '**');
    expect(s.doc.toString()).toBe('**hello** world');
    expect(selected(s)).toBe('hello');
  });

  it('unwraps a selection that is already wrapped', () => {
    const s = run('**hello** world', [[2, 7]], '**');
    expect(s.doc.toString()).toBe('hello world');
    expect(selected(s)).toBe('hello');
  });

  it('unwraps when the markers are inside the selection', () => {
    const s = run('**hello** world', [[0, 9]], '**');
    expect(s.doc.toString()).toBe('hello world');
  });

  it('inserts a marker pair with the cursor between them and removes empty pair on second toggle', () => {
    const s1 = run('ab', [[1, 1]], '*');
    expect(s1.doc.toString()).toBe('a**b');
    expect(s1.selection.main.head).toBe(2);

    const s2 = run(s1.doc.toString(), [[2, 2]], '*');
    expect(s2.doc.toString()).toBe('ab');
    expect(s2.selection.main.head).toBe(1);
  });

  it('handles several selections', () => {
    const s = run('one two', [[0, 3], [4, 7]], '*');
    expect(s.doc.toString()).toBe('*one* *two*');
  });

  it('adds italic on top of bold without losing bold', () => {
    const s = run('**hello** world', [[2, 7]], '*');
    expect(s.doc.toString()).toBe('***hello*** world');
    expect(selected(s)).toBe('hello');
  });

  it('removes bold from bold+italic leaving italic intact', () => {
    const s = run('***hello*** world', [[3, 8]], '**');
    expect(s.doc.toString()).toBe('*hello* world');
    expect(selected(s)).toBe('hello');
  });

  it('removes italic from bold+italic leaving bold intact', () => {
    const s = run('***hello*** world', [[3, 8]], '*');
    expect(s.doc.toString()).toBe('**hello** world');
    expect(selected(s)).toBe('hello');
  });

  it('removes bold cleanly across mixed bold+italic and bold spans', () => {
    const s = run('***foo*** **bar**', [[0, 17]], '**');
    expect(s.doc.toString()).toBe('*foo* bar');
  });

  it('applies italic cleanly across mixed bold+italic and bold spans', () => {
    const s = run('***foo*** **bar**', [[0, 17]], '*');
    expect(s.doc.toString()).toBe('***foo*** ***bar***');
  });

  it('splits bold span when unbolding a partial selection inside bold', () => {
    const s = run('**hello world**', [[8, 13]], '**');
    expect(s.doc.toString()).toBe('**hello** world');
    expect(selected(s)).toBe('world');
  });

  it('keeps leading and trailing whitespace outside markers', () => {
    const s = run('say hello now', [[3, 10]], '**');
    expect(s.doc.toString()).toBe('say **hello** now');
    expect(selected(s)).toBe('hello');
  });

  it('applies bold per non-empty line on multi-line selection', () => {
    const s = run('line one\n\nline two', [[0, 18]], '**');
    expect(s.doc.toString()).toBe('**line one**\n\n**line two**');
  });

  it('wraps inline code outside backticks when bolding code', () => {
    const s = run('use `softmax` here', [[5, 12]], '**');
    expect(s.doc.toString()).toBe('use **`softmax`** here');
  });

  it('preserves heading prefix when bolding text on a heading line', () => {
    const s = run('## Hello world', [[3, 8]], '**');
    expect(s.doc.toString()).toBe('## **Hello** world');
  });

  // R2 regression tests: never rewrite unrelated text or URLs on the same line, and only change affected range
  it('does not corrupt literal asterisks elsewhere on the same line', () => {
    const doc = 'cost = 5 * 3 * price total';
    const { state, tr } = runWithTr(toggleMarkup('**'), doc, [[21, 26]]);
    expect(state.doc.toString()).toBe('cost = 5 * 3 * price **total**');
    const touchedRanges: Array<[number, number]> = [];
    tr.changes.iterChangedRanges((fromA, toA) => touchedRanges.push([fromA, toA]));
    expect(touchedRanges).toEqual([[21, 26]]);
  });

  it('does not corrupt markdown links containing asterisks on the same line', () => {
    const doc = '[x](http://a.com/*/b) end * star';
    const { state, tr } = runWithTr(toggleMarkup('**'), doc, [[22, 25]]);
    expect(state.doc.toString()).toBe('[x](http://a.com/*/b) **end** * star');
    const touchedRanges: Array<[number, number]> = [];
    tr.changes.iterChangedRanges((fromA, toA) => touchedRanges.push([fromA, toA]));
    expect(touchedRanges).toEqual([[22, 25]]);
  });

  it('dispatches minimal changes instead of replacing the entire document', () => {
    const doc = 'first paragraph\n\nsecond paragraph\n\nthird paragraph';
    const { state, tr } = runWithTr(toggleMarkup('**'), doc, [[17, 23]]);
    expect(state.doc.toString()).toBe('first paragraph\n\n**second** paragraph\n\nthird paragraph');
    const touchedRanges: Array<[number, number]> = [];
    tr.changes.iterChangedRanges((fromA, toA) => touchedRanges.push([fromA, toA]));
    expect(touchedRanges).toEqual([[17, 23]]);
  });
});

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

  it('unwraps an existing link when selecting the whole link', () => {
    const s = runCmd(wrapLink, 'read [this](https://example.com) now', 5, 32);
    expect(s.doc.toString()).toBe('read this now');
    expect(selected(s)).toBe('this');
  });

  it('unwraps an existing link when selecting only its label (R2 regression)', () => {
    const { state, tr } = runWithTr(wrapLink, 'read [abc](url) now', [[6, 9]]);
    expect(state.doc.toString()).toBe('read abc now');
    expect(selected(state)).toBe('abc');
    const touchedRanges: Array<[number, number]> = [];
    tr.changes.iterChangedRanges((fromA, toA) => touchedRanges.push([fromA, toA]));
    expect(touchedRanges).toEqual([[5, 15]]);
  });
});

describe('applyHeadingLevel', () => {
  it('sets heading prefix at line start even when cursor is mid-line', () => {
    const { state, tr } = runWithTr(applyHeadingLevel(2), 'Hello world', [[6, 6]]);
    expect(state.doc.toString()).toBe('## Hello world');
    const touchedRanges: Array<[number, number]> = [];
    tr.changes.iterChangedRanges((fromA, toA) => touchedRanges.push([fromA, toA]));
    expect(touchedRanges).toEqual([[0, 0]]);
  });

  it('replaces an existing heading level instead of stacking hashes', () => {
    const s = runCmd(applyHeadingLevel(3), '## Hello world', 5, 5);
    expect(s.doc.toString()).toBe('### Hello world');
  });

  it('removes heading prefix when setting level 0 (Body)', () => {
    const s = runCmd(applyHeadingLevel(0), '### Hello world', 6, 6);
    expect(s.doc.toString()).toBe('Hello world');
  });
});

describe('applyLinePrefix', () => {
  it('toggles bullet prefix on every selected line', () => {
    const added = runCmd(applyLinePrefix('bullet'), 'one\ntwo', 0, 7);
    expect(added.doc.toString()).toBe('- one\n- two');

    const removed = runCmd(applyLinePrefix('bullet'), added.doc.toString(), 0, added.doc.length);
    expect(removed.doc.toString()).toBe('one\ntwo');
  });

  it('switches cleanly from bullet list to numbered list', () => {
    const s = runCmd(applyLinePrefix('ordered'), '- one\n- two', 0, 11);
    expect(s.doc.toString()).toBe('1. one\n2. two');
  });

  it('toggles task checkbox and blockquote prefixes', () => {
    const task = runCmd(applyLinePrefix('task'), 'read paper', 4, 4);
    expect(task.doc.toString()).toBe('- [ ] read paper');

    const quote = runCmd(applyLinePrefix('quote'), 'important claim', 2, 2);
    expect(quote.doc.toString()).toBe('> important claim');
  });
});

describe('wikilink and inline code atomic wrapping', () => {
  it('wraps bold outside [[wikilink]] when selecting text inside the brackets', () => {
    const doc = 'See [[Attention]] here';
    const start = doc.indexOf('Attention');
    const s = runCmd(toggleMarkup('**'), doc, start, start + 'Attention'.length);
    expect(s.doc.toString()).toBe('See **[[Attention]]** here');

    // Toggling bold again unwraps back to plain [[Attention]]
    const start2 = s.doc.toString().indexOf('Attention');
    const s2 = runCmd(toggleMarkup('**'), s.doc.toString(), start2, start2 + 'Attention'.length);
    expect(s2.doc.toString()).toBe('See [[Attention]] here');
  });

  it('wraps bold outside the whole inline code span instead of splitting it', () => {
    const doc = 'Run `foo bar` now';
    const start = doc.indexOf('foo');
    const s = runCmd(toggleMarkup('**'), doc, start, start + 'foo'.length);
    expect(s.doc.toString()).toBe('Run **`foo bar`** now');
  });
});
