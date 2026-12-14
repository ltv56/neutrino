import { historyField } from '@codemirror/commands';
import { EditorState, type Extension } from '@codemirror/state';
import { remoteContent } from './remoteContent';

// An editor is destroyed on every tab switch; this keeps what undo needs until it comes back
const kept = new Map<string, unknown>();
const fields = { history: historyField };

export function keepHistory(key: string, state: EditorState): void {
  kept.set(key, state.toJSON(fields));
}

/** The state for a new editor: the kept one brought up to `content`, or a fresh one. */
export function restoreState(key: string | undefined, content: string, extensions: Extension): EditorState {
  const json = key ? kept.get(key) : undefined;
  if (!json) return EditorState.create({ doc: content, extensions });
  const state = EditorState.fromJSON(json, { extensions }, fields);
  const change = remoteContent(state, content);
  return change ? state.update(change).state : state;
}
