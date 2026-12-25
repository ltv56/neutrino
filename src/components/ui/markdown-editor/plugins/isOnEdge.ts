import type { EditorView } from '@codemirror/view';

/** The cursor is on the same row on screen as a place: the next arrow key leaves a wrapped line. */
export const isOnEdge = (view: EditorView, edge: number): boolean => {
  const at = view.coordsAtPos(view.state.selection.main.head);
  const end = view.coordsAtPos(edge);
  return !at || !end || Math.abs(at.top - end.top) < 4;
};
