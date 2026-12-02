import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { activeFormats } from './activeFormats';

const at = (doc: string, from: number, to: number): string[] => {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [markdown({ base: markdownLanguage })],
  });
  ensureSyntaxTree(state, doc.length, 1000);
  return [...activeFormats(state)].sort();
};

describe('activeFormats', () => {
  it('reports nothing for plain text', () => {
    expect(at('plain words here', 0, 5)).toEqual([]);
  });

  it('reports bold when the selection is inside ** **', () => {
    expect(at('a **bold** b', 4, 8)).toEqual(['bold']);
  });

  it('reports bold when the selection includes the markers', () => {
    expect(at('a **bold** b', 2, 10)).toEqual(['bold']);
  });

  it('reports italic, strike and code', () => {
    expect(at('a *it* b', 3, 5)).toEqual(['italic']);
    expect(at('a ~~gone~~ b', 4, 8)).toEqual(['strike']);
    expect(at('a `code` b', 3, 7)).toEqual(['code']);
  });

  it('reports every format around the selection', () => {
    expect(at('**bold *both* bold**', 8, 12)).toEqual(['bold', 'italic']);
  });

  it('reports a markdown link and a wiki link', () => {
    expect(at('see [this](u) now', 5, 9)).toEqual(['link']);
    expect(at('see [[Masked LM]] now', 6, 15)).toEqual(['wikilink']);
  });

  it('does not report a format when the selection reaches outside it', () => {
    expect(at('a **bold** b', 0, 8)).toEqual([]);
  });
});
