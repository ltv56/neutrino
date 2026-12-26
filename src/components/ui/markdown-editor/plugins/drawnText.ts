import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { findField } from './findMatches';
import { isOnEdge } from './isOnEdge';

/** Text that is shown as a drawing until the cursor is in it. */
interface Drawn {
  from: number;
  to: number;
}

/** Whether the note is being written in. Until then the cursor at 0 is not a place someone chose. */
export const setNoteFocus = StateEffect.define<boolean>();

export const focusField = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => tr.effects.reduce((last, effect) => (effect.is(setNoteFocus) ? effect.value : last), value),
});

/** The one shown as text, -1 for none. */
export function openAt(state: EditorState, drawn: Drawn[]): number {
  // A match in a drawing could not be seen
  const search = state.field(findField, false);
  const match = search?.matches[search.active];
  const reached = match ? drawn.findIndex((one) => match.from >= one.from && match.to <= one.to) : -1;
  if (reached !== -1) return reached;
  if (!state.field(focusField) || !state.facet(EditorView.editable)) return -1;
  const { from, to } = state.selection.main;
  return drawn.findIndex((one) => from >= one.from && to <= one.to);
}

/** Up and Down go into a drawn block, which has no lines of its own to stop on. */
export function enterBlock<T extends Drawn>(
  view: EditorView,
  dir: 1 | -1,
  blocks: T[],
  inside: (state: EditorState, block: T, atEnd: boolean) => number
): boolean {
  const { state } = view;
  const { head, empty } = state.selection.main;
  if (!empty || !state.facet(EditorView.editable)) return false;
  const line = state.doc.lineAt(head);
  const block = blocks.find((one) => (dir === 1 ? one.from === line.to + 1 : one.to === line.from - 1));
  if (!block || !isOnEdge(view, dir === 1 ? line.to : line.from)) return false;
  view.dispatch({ selection: { anchor: inside(state, block, dir === -1) }, scrollIntoView: true });
  return true;
}

/** Another window in front keeps the text open; a click elsewhere in the app does not. */
function followFocus(view: EditorView): void {
  // Not focusChangeEffect: CodeMirror drops it when a table cell is filled in the same moment
  window.setTimeout(() => {
    const isFocused = document.activeElement === view.contentDOM;
    if (view.dom.isConnected && isFocused !== view.state.field(focusField)) view.dispatch({ effects: setNoteFocus.of(isFocused) });
  });
}

export const noteFocus: Extension = [
  focusField,
  EditorView.domEventHandlers({
    focus: (_, view) => followFocus(view),
    blur: (_, view) => followFocus(view),
  }),
];
