import { describe, expect, it } from 'vitest';
import { history, undo } from '@codemirror/commands';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { remoteContent } from './remoteContent';

const editor = (doc: string) => {
  let state = EditorState.create({ doc, extensions: [history()] });
  return {
    apply: (spec: TransactionSpec | null) => {
      if (spec) state = state.update(spec).state;
    },
    undo: () => undo({ state, dispatch: (tr) => { state = tr.state; } }),
    get state() {
      return state;
    },
    get text() {
      return state.doc.toString();
    },
  };
};

describe('remoteContent', () => {
  it('keeps the other editor text when this one undoes its own typing', () => {
    const b = editor('start\n\nend');
    b.apply({ changes: { from: 10, insert: ' mine' }, userEvent: 'input.type' });
    b.apply(remoteContent(b.state, 'start theirs\n\nend mine'));
    b.undo();
    expect(b.text).toBe('start theirs\n\nend');
  });

  it('leaves nothing to undo after only the other editor typed', () => {
    const b = editor('start');
    b.apply(remoteContent(b.state, 'start theirs'));
    b.undo();
    expect(b.text).toBe('start theirs');
  });

  it('does not move a cursor that sits before the change', () => {
    const b = editor('one two');
    b.apply({ selection: { anchor: 3 } });
    b.apply(remoteContent(b.state, 'one two three'));
    expect(b.state.selection.main.head).toBe(3);
  });

  it('handles removed and repeated text', () => {
    const b = editor('aaaa');
    b.apply(remoteContent(b.state, 'aa'));
    expect(b.text).toBe('aa');
    b.apply(remoteContent(b.state, 'aaa'));
    expect(b.text).toBe('aaa');
  });

  it('does nothing when the text is the same', () => {
    expect(remoteContent(editor('same').state, 'same')).toBeNull();
  });

  it('reads Windows line endings as the same lines', () => {
    expect(remoteContent(editor('a\nb').state, 'a\r\nb')).toBeNull();
    const b = editor('a\nb');
    b.apply(remoteContent(b.state, 'a\r\nb\r\nc'));
    expect(b.text).toBe('a\nb\nc');
  });

  it('can still undo a deletion that sits between two remote changes', () => {
    const b = editor('[[Old]] x DEL y [[Old]]');
    b.apply({ changes: { from: 9, to: 13 }, userEvent: 'delete' });
    b.apply(remoteContent(b.state, '[[New]] x y [[New]]'));
    b.undo();
    expect(b.text).toBe('[[New]] x DEL y [[New]]');
  });

  it('can still undo typing that sits between two remote changes', () => {
    const b = editor('[[Old]] y [[Old]]');
    b.apply({ changes: { from: 9, insert: ' mine' }, userEvent: 'input.type' });
    b.apply(remoteContent(b.state, '[[New]] y mine [[New]]'));
    b.undo();
    expect(b.text).toBe('[[New]] y [[New]]');
  });
});
