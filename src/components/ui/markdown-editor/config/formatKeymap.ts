import { EditorSelection, type StateCommand } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';

const toggleWrap =
  (open: string, close: string): StateCommand =>
  ({ state, dispatch }) => {
    const tr = state.changeByRange((range) => {
      const { from, to } = range;
      if (from === to) {
        return {
          changes: { from, insert: open + close },
          range: EditorSelection.cursor(from + open.length),
        };
      }
      const outside =
        state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close;
      if (outside) {
        return {
          changes: [
            { from: from - open.length, to: from },
            { from: to, to: to + close.length },
          ],
          range: EditorSelection.range(from - open.length, to - open.length),
        };
      }
      const text = state.sliceDoc(from, to);
      if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
        return {
          changes: [
            { from, to: from + open.length },
            { from: to - close.length, to },
          ],
          range: EditorSelection.range(from, to - open.length - close.length),
        };
      }
      return {
        changes: [
          { from, insert: open },
          { from: to, insert: close },
        ],
        range: EditorSelection.range(from + open.length, to + open.length),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    return true;
  };

export const toggleMarkup = (marker: string): StateCommand => toggleWrap(marker, marker);

export const wrapWikiLink: StateCommand = toggleWrap('[[', ']]');

const URL_PLACEHOLDER = 'url';

export const wrapLink: StateCommand = ({ state, dispatch }) => {
  const tr = state.changeByRange((range) => {
    const suffix = `](${URL_PLACEHOLDER})`;
    const urlFrom = range.to + 3;
    return {
      changes: [
        { from: range.from, insert: '[' },
        { from: range.to, insert: suffix },
      ],
      range: EditorSelection.range(urlFrom, urlFrom + URL_PLACEHOLDER.length),
    };
  });
  dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

export const formatKeymap: KeyBinding[] = [
  { key: 'Mod-b', run: toggleMarkup('**') },
  { key: 'Mod-i', run: toggleMarkup('*') },
];
