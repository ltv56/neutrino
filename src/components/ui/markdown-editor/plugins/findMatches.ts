import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { findInNote, findToReplace, nextMatch, type NoteMatch } from '@/lib/noteFind';
import { parseQuoteLine } from '@/lib/quoteToNote';

interface Search {
  query: string;
  /** Only what a replacement may change. */
  isReplacing: boolean;
}

export interface FindState extends Search {
  matches: NoteMatch[];
  /** Index of the match the reader is on, -1 for none. */
  active: number;
}

/** Starts a search, or ends it with null. */
export const setSearch = StateEffect.define<Search | null>();
/** Moves to the first match at or after a place, wrapping. */
export const seekMatch = StateEffect.define<number>();

const matchesOf = (state: EditorState, { query, isReplacing }: Search): NoteMatch[] =>
  (isReplacing ? findToReplace : findInNote)(state.doc.toString(), query);

const match = Decoration.mark({ class: 'cm-find-match' });
const activeMatch = Decoration.mark({ class: 'cm-find-match cm-find-active' });
// A quote is drawn as a card, which a mark cannot reach into
const activeCard = Decoration.line({ class: 'cm-find-card' });

export const findField = StateField.define<FindState | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    if (next && tr.docChanged) {
      const last = next.matches[next.active];
      const matches = matchesOf(tr.state, next);
      const at = last ? tr.changes.mapPos(last.from, 1) : -1;
      next = { ...next, matches, active: matches.findIndex(({ from }) => from === at) };
    }
    for (const effect of tr.effects) {
      if (effect.is(setSearch)) {
        next = effect.value && { ...effect.value, matches: matchesOf(tr.state, effect.value), active: -1 };
      } else if (effect.is(seekMatch) && next) {
        next = { ...next, active: nextMatch(next.matches, effect.value) };
      }
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state): DecorationSet => {
      const found = state.field(field);
      if (!found) return Decoration.none;
      const marks: Range<Decoration>[] = found.matches.map(({ from, to }, i) => (i === found.active ? activeMatch : match).range(from, to));
      const active = found.matches[found.active];
      const line = active && state.doc.lineAt(active.from);
      if (line && parseQuoteLine(line.text)) marks.push(activeCard.range(line.from));
      return Decoration.set(marks, true);
    }),
});
