import { describe, it, expect } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { listKeymap } from './listKeymap';

function pressEnter(doc: string, pos?: number): { doc: string; anchor: number } {
  const anchor = pos ?? doc.length;
  let state = EditorState.create({
    doc,
    selection: { anchor },
  });
  const fakeView = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;

  const enterBinding = listKeymap.find((b) => b.key === 'Enter');
  enterBinding?.run?.(fakeView);
  return {
    doc: state.doc.toString(),
    anchor: state.selection.main.anchor,
  };
}

describe('listKeymap Enter handling', () => {
  it('continues a non-empty task item with an unchecked checkbox', () => {
    const res = pressEnter('- [ ] Buy milk');
    expect(res.doc).toBe('- [ ] Buy milk\n- [ ] ');
    expect(res.anchor).toBe(res.doc.length);
  });

  it('continues a checked task item with an unchecked checkbox', () => {
    const res = pressEnter('  - [x] Done task');
    expect(res.doc).toBe('  - [x] Done task\n  - [ ] ');
  });

  it('exits an empty task item on Enter instead of creating another checkbox', () => {
    const res = pressEnter('- [ ] ');
    expect(res.doc).toBe('');
    expect(res.anchor).toBe(0);
  });

  it('exits an empty bullet item on Enter', () => {
    const res = pressEnter('- First\n- ');
    expect(res.doc).toBe('- First\n');
    expect(res.anchor).toBe(res.doc.length);
  });

  it('exits an empty numbered item on Enter', () => {
    const res = pressEnter('1. First\n2. ');
    expect(res.doc).toBe('1. First\n');
    expect(res.anchor).toBe(res.doc.length);
  });

  it('continues non-empty bullet and numbered lists', () => {
    expect(pressEnter('- Hello').doc).toBe('- Hello\n- ');
    expect(pressEnter('1. Hello').doc).toBe('1. Hello\n2. ');
  });
});
