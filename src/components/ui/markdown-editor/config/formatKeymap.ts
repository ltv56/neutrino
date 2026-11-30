import { EditorSelection, type StateCommand } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';

export const toggleMarkup =
  (marker: string): StateCommand =>
  ({ state, dispatch }) => {
    const len = marker.length;
    const tr = state.changeByRange((range) => {
      const { from, to } = range;
      if (from === to) {
        return {
          changes: { from, insert: marker + marker },
          range: EditorSelection.cursor(from + len),
        };
      }
      const outside =
        state.sliceDoc(from - len, from) === marker && state.sliceDoc(to, to + len) === marker;
      if (outside) {
        return {
          changes: [
            { from: from - len, to: from },
            { from: to, to: to + len },
          ],
          range: EditorSelection.range(from - len, to - len),
        };
      }
      const text = state.sliceDoc(from, to);
      if (text.length >= len * 2 && text.startsWith(marker) && text.endsWith(marker)) {
        return {
          changes: [
            { from, to: from + len },
            { from: to - len, to },
          ],
          range: EditorSelection.range(from, to - len * 2),
        };
      }
      return {
        changes: [
          { from, insert: marker },
          { from: to, insert: marker },
        ],
        range: EditorSelection.range(from + len, to + len),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };

export const formatKeymap: KeyBinding[] = [
  { key: 'Mod-b', run: toggleMarkup('**') },
  { key: 'Mod-i', run: toggleMarkup('*') },
];
