import { describe, expect, it } from 'vitest';
import { history, undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { keepHistory, restoreState } from './editorHistory';

const extensions = [history()];

const typedThenClosed = (key: string): void => {
  const state = EditorState.create({ doc: 'start', extensions });
  keepHistory(key, state.update({ changes: { from: 5, insert: ' typed' }, selection: { anchor: 11 }, userEvent: 'input.type' }).state);
};

const undone = (state: EditorState): string => {
  let next = state;
  undo({ state, dispatch: (tr) => { next = tr.state; } });
  return next.doc.toString();
};

describe('editor history across remounts', () => {
  it('undoes typing done before the editor was closed, with the cursor where it was', () => {
    typedThenClosed('left:n1');
    const state = restoreState('left:n1', 'start typed', extensions);
    expect(state.selection.main.head).toBe(11);
    expect(undone(state)).toBe('start');
  });

  it('keeps text that changed elsewhere while it was closed', () => {
    typedThenClosed('left:n2');
    const state = restoreState('left:n2', 'zero start typed', extensions);
    expect(state.doc.toString()).toBe('zero start typed');
    expect(undone(state)).toBe('zero start');
  });

  it('gives another pane no history of this one', () => {
    typedThenClosed('left:n3');
    expect(undone(restoreState('right:n3', 'start typed', extensions))).toBe('start typed');
  });
});
