import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { redo, undo } from '@codemirror/commands';
import { StateEffect, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { findField, seekMatch, setSearch, type FindState } from '@/components/ui/markdown-editor/plugins/findMatches';
import { editorInUse } from '@/components/ui/markdown-editor/plugins/cellEditor';
import { isInTable } from '@/components/ui/markdown-editor/plugins/tables';
import { escapeCell } from '@/lib/markdownTable';
import { findInNote, type NoteMatch } from '@/lib/noteFind';
import { OVERLAYS } from '@/lib/pdfShortcuts';

const MAX_PREFILL = 200;
// Room kept around a match: the bar floats over nothing, but a match at the very edge is easy to miss
const EDGE = 40;

export interface NoteFind {
  isOpen: boolean;
  isReplacing: boolean;
  focusRequest: { count: number; field: 'query' | 'replacement' };
  query: string;
  replacement: string;
  total: number;
  status: string;
  setQuery: (query: string) => void;
  setReplacement: (text: string) => void;
  setReplacing: (isReplacing: boolean) => void;
  step: (dir: 1 | -1) => void;
  replace: () => void;
  replaceAll: () => void;
  /** Undoes or redoes a replacement from inside the bar; false when typing came after it. */
  undoReplace: (isRedo: boolean) => boolean;
  close: () => void;
}

interface UseNoteFindOptions {
  viewRef: RefObject<EditorView | null>;
  rootRef: RefObject<HTMLElement | null>;
  noteId: string | undefined;
  /** The pane that has the keyboard. */
  isFocused: boolean;
  isReadOnly: boolean;
}

const fieldOf = (view: EditorView): FindState | null => view.state.field(findField, false) ?? null;

/** Where the reader is: the cursor when it can be seen, else the top of what is on screen. */
function placeOf(view: EditorView): number {
  const cursor = view.state.selection.main.from;
  const box = view.dom.parentElement?.getBoundingClientRect();
  const at = view.coordsAtPos(cursor);
  if (!box || (at && at.bottom > box.top && at.top < box.bottom)) return cursor;
  return view.posAtCoords({ x: box.left + box.width / 2, y: box.top + 1 }, false);
}

/** Scrolls only when the match is out of sight. The cursor goes along, which opens a link that hides it. */
function show(view: EditorView): void {
  const found = fieldOf(view);
  const match = found?.matches[found.active];
  if (!match) return;
  view.dispatch({ selection: { anchor: match.from } });
  const box = view.dom.parentElement?.getBoundingClientRect();
  if (isInTable(view.state, match.from) && showInTable(view, box)) return;
  const at = view.coordsAtPos(match.from);
  if (box && at && at.top >= box.top + EDGE && at.bottom <= box.bottom - EDGE) return;
  view.dispatch({ effects: EditorView.scrollIntoView(match.from, { y: 'center' }) });
}

/** Scrolls to the match in a drawn table, which has no places the editor knows. False when it is not drawn. */
function showInTable(view: EditorView, box: DOMRect | undefined): boolean {
  const find = (): HTMLElement | null => view.dom.querySelector('.cm-table .cm-find-active');
  const el = find();
  if (el && box) {
    const { top, bottom } = el.getBoundingClientRect();
    const isInSight = top >= box.top + EDGE && bottom <= box.bottom - EDGE;
    el.scrollIntoView({ block: isInSight ? 'nearest' : 'center', inline: 'nearest' });
    return true;
  }
  // Too far away to be drawn yet: the editor scrolls to the table first
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => find()?.scrollIntoView({ block: 'center', inline: 'nearest' })));
  return false;
}

/** The replacement as it is written at a place: a pipe would split a table cell. */
const replacementAt = (view: EditorView, { from }: NoteMatch, text: string): string => (isInTable(view.state, from) ? escapeCell(text) : text);

export function useNoteFind({ viewRef, rootRef, noteId, isFocused, isReadOnly }: UseNoteFindOptions): NoteFind {
  const [isOpen, setIsOpen] = useState(false);
  const [wantsReplace, setWantsReplace] = useState(false);
  const [focusRequest, setFocusRequest] = useState<NoteFind['focusRequest']>({ count: 0, field: 'query' });
  const [query, setQueryText] = useState('');
  const [replacement, setReplacementText] = useState('');
  const [found, setFound] = useState<FindState | null>(null);
  const [replaced, setReplaced] = useState<number | null>(null);
  // Ctrl+Z in the bar takes back a replacement until something is typed there
  const canUndoRef = useRef(false);
  // Typing more letters searches again from here, not from the match the last letters led to
  const originRef = useRef(0);
  const isReplacing = wantsReplace && !isReadOnly;

  // The editor learns to search on first use, so a note that is only read or written pays nothing for it
  const dispatch = useCallback(
    (spec: TransactionSpec): EditorView | null => {
      const view = viewRef.current;
      if (!view) return null;
      if (view.state.field(findField, false) === undefined) {
        const report = EditorView.updateListener.of((update) => {
          const next = update.state.field(findField, false) ?? null;
          if (next !== (update.startState.field(findField, false) ?? null)) setFound(next);
        });
        view.dispatch({ effects: StateEffect.appendConfig.of([findField, report]) });
      }
      view.dispatch(spec);
      return view;
    },
    [viewRef]
  );

  const search = useCallback(
    (text: string, replacing: boolean): void => {
      setReplaced(null);
      canUndoRef.current = false;
      const view = dispatch({ effects: [setSearch.of({ query: text, isReplacing: replacing }), seekMatch.of(originRef.current)] });
      if (view) show(view);
    },
    [dispatch]
  );

  const setQuery = (text: string): void => {
    setQueryText(text);
    search(text, isReplacing);
  };

  const setReplacing = (next: boolean): void => {
    setWantsReplace(next);
    search(query, next);
    setFocusRequest(({ count }) => ({ count: count + 1, field: next && query ? 'replacement' : 'query' }));
  };

  const open = (replacing: boolean): void => {
    const view = viewRef.current;
    if (!view) return;
    const { state, hasFocus } = editorInUse(view);
    const { from, to } = state.selection.main;
    const selected = hasFocus && to - from <= MAX_PREFILL ? state.sliceDoc(from, to) : '';
    const text = selected.trim() && !selected.includes('\n') ? selected : query;
    const next = !isReadOnly && (replacing || (isOpen && wantsReplace));
    if (!isOpen || text !== query) originRef.current = placeOf(view);
    setIsOpen(true);
    setWantsReplace(next);
    setQueryText(text);
    if (!isOpen || text !== query || next !== isReplacing) search(text, next);
    setFocusRequest(({ count }) => ({ count: count + 1, field: replacing && text && !isReadOnly ? 'replacement' : 'query' }));
  };

  const close = useCallback((): void => {
    setIsOpen(false);
    setWantsReplace(false);
    setQueryText('');
    setReplacementText('');
    setFound(null);
    setReplaced(null);
    const view = viewRef.current;
    if (view && fieldOf(view)) view.dispatch({ effects: setSearch.of(null) });
  }, [viewRef]);

  const closeToNote = (): void => {
    close();
    if (!isReadOnly) viewRef.current?.focus();
  };

  // the bar belongs to the note it was opened on
  useEffect(() => close, [noteId, close]);

  const step = (dir: 1 | -1): void => {
    const view = viewRef.current;
    const now = view && fieldOf(view);
    if (!view || !now || now.matches.length === 0) return;
    const { matches, active } = now;
    const index = active === -1 ? nextFrom(view, matches, dir) : (active + dir + matches.length) % matches.length;
    originRef.current = matches[index].from;
    view.dispatch({ effects: seekMatch.of(matches[index].from) });
    show(view);
  };

  const replace = (): void => {
    const view = viewRef.current;
    const now = view && fieldOf(view);
    if (!view || !now || isReadOnly) return;
    const match = now.matches[now.active];
    if (!match) return step(1);
    const insert = replacementAt(view, match, replacement);
    originRef.current = match.from + insert.length;
    view.dispatch({
      changes: { ...match, insert },
      effects: seekMatch.of(originRef.current),
      userEvent: 'input.replace',
    });
    setReplaced(1);
    canUndoRef.current = true;
    show(view);
  };

  const replaceAll = (): void => {
    const view = viewRef.current;
    const now = view && fieldOf(view);
    if (!view || !now || isReadOnly || now.matches.length === 0) return;
    view.dispatch({ changes: now.matches.map((match) => ({ ...match, insert: replacementAt(view, match, replacement) })), userEvent: 'input.replace.all' });
    setReplaced(now.matches.length);
    canUndoRef.current = true;
  };

  const undoReplace = (isRedo: boolean): boolean => {
    const view = viewRef.current;
    if (!view || !canUndoRef.current || isReadOnly) return false;
    (isRedo ? redo : undo)(view);
    setReplaced(null);
    return true;
  };

  // reading mode was turned on or off while the replace row was open
  const isStale = isOpen && found !== null && found.isReplacing !== isReplacing;
  useEffect(() => {
    if (isStale) search(query, isReplacing);
  }, [isStale, query, isReplacing, search]);

  const keysRef = useRef({ open, closeToNote });
  useEffect(() => {
    keysRef.current = { open, closeToNote };
  });

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent): void => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (key !== 'f' && key !== 'h')) return;
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || window.document.querySelector(OVERLAYS)) return;
      // text being written somewhere else keeps its keys
      if (target?.closest('.cm-editor, textarea, [contenteditable="true"]') && !rootRef.current?.contains(target)) return;
      e.preventDefault();
      keysRef.current.open(key === 'h');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, rootRef]);

  // Captured, so nothing else spends this Esc; the list of link suggestions closes first
  useEffect(() => {
    if (!isFocused || !isOpen) return;
    const onEscape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || window.document.querySelector(`${OVERLAYS}, .cm-tooltip-autocomplete`)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea') && !target.closest('[role="search"]')) return;
      e.preventDefault();
      e.stopPropagation();
      keysRef.current.closeToNote();
    };
    window.document.addEventListener('keydown', onEscape, true);
    return () => window.document.removeEventListener('keydown', onEscape, true);
  }, [isFocused, isOpen]);

  const total = found?.matches.length ?? 0;
  return {
    isOpen,
    isReplacing,
    focusRequest,
    query,
    replacement,
    total,
    status: statusOf(found, replaced, viewRef.current),
    setQuery,
    setReplacement: (text) => {
      setReplacementText(text);
      setReplaced(null);
      canUndoRef.current = false;
    },
    setReplacing,
    step,
    replace,
    replaceAll,
    undoReplace,
    close: closeToNote,
  };
}

function nextFrom(view: EditorView, matches: { from: number }[], dir: 1 | -1): number {
  const cursor = view.state.selection.main.from;
  const after = matches.findIndex(({ from }) => from >= cursor);
  if (dir === 1) return Math.max(0, after);
  return (after === -1 ? matches.length : after || matches.length) - 1;
}

function statusOf(found: FindState | null, replaced: number | null, view: EditorView | null): string {
  if (!found || found.query.trim() === '') return '';
  if (replaced !== null && replaced !== 1) return `${replaced} replaced`;
  const total = found.matches.length;
  if (total > 0) return `${found.active === -1 ? '–' : found.active + 1} / ${total}`;
  if (replaced !== null) return `${replaced} replaced`;
  // found without the accents typed, or only in quotes and links
  const isLeftAlone = found.isReplacing && view !== null && findInNote(view.state.doc.toString(), found.query).length > 0;
  return isLeftAlone ? 'Nothing to replace' : 'No results';
}
