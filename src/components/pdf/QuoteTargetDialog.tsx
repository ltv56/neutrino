import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus } from 'lucide-react';
import { noteService } from '@/services';
import { freeTitle } from '@/lib/paperNote';
import { useExitFade } from '@/lib/useExitFade';

interface NoteOption {
  id: string;
  title: string;
}

interface QuoteTargetDialogProps {
  anchor: { x: number; y: number }; // bottom-left of the quoted text
  from?: { noteId: string; title: string; box: DOMRect }; // moving: grows out of that toast
  what: 'quote' | 'figure' | null; // null: nothing to add, the note is only opened
  currentId?: string; // open already, so not offered
  defaultTitle: string;
  sessionId?: string; // titles are unique per session
  onPick: (note: NoteOption) => void;
  onCreate: (title: string) => void;
  onClose: () => void;
}

const LIMIT = 5;
const MIN_MOVE_WIDTH = 260; // a short toast is too narrow for a list

/** Picks a note, or makes one: for a quote when no note is open, to move it from the "Added to" toast, or to open. */
const QuoteTargetDialog: React.FC<QuoteTargetDialogProps> = ({ anchor, from, what, currentId, defaultTitle, sessionId, onPick, onCreate, onClose }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: anchor.x, top: anchor.y + 6 });
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState<NoteOption[] | null>(null); // null until the first list arrives
  const [index, setIndex] = useState(0);
  const [listedFor, setListedFor] = useState(''); // the query the shown rows answer
  const [existing, setExisting] = useState<Array<NoteOption & { session_id?: string }>>([]);

  useEffect(() => {
    const query = search.trim();
    let stale = false;
    const request = query
      ? noteService.searchTitles(query, LIMIT)
      : noteService.getAll().then((all) => [...all].sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
    request
      .then((found) => {
        if (stale) return;
        setListedFor(query);
        setNotes(found.map((n) => ({ id: n.id, title: n.title })));
        // row 0 is the current note when moving, so start on the first other one
        setIndex(from && !query && found.some((n) => n.id !== from.noteId) ? 1 : 0);
      })
      .catch((err) => {
        console.error('Failed to list notes:', err);
        if (!stale) setNotes([]);
      });
    return () => {
      stale = true;
    };
  }, [search, from]);

  useEffect(() => {
    noteService
      .getAll()
      .then(setExisting)
      .catch((err) => console.error('Failed to list notes:', err));
  }, []);

  // Keep the whole box on screen; it grows as results arrive
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const { offsetWidth: width, offsetHeight: height } = box;
    const below = anchor.y + 6;
    setPosition({
      left: Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8)),
      top: below + height <= window.innerHeight - 8 ? below : Math.max(8, anchor.y - height - 28),
    });
  }, [anchor, notes]);

  const moveWidth = from ? Math.max(from.box.width, MIN_MOVE_WIDTH) : 0;
  const inSession = existing.filter((n) => (n.session_id ?? undefined) === sessionId);
  // a quote joins the note of that name, while a reader who opens one may want a second
  const newTitle = search.trim() || (what ? defaultTitle : freeTitle(defaultTitle, inSession.map((n) => n.title)));
  // a note that already has the title "Create" would use
  const same = inSession.find((n) => n.title === newTitle);
  const others = (notes ?? []).filter((n) => n.id !== from?.noteId && n.id !== currentId);
  const found = (from && !search.trim() ? [{ id: from.noteId, title: from.title }, ...others] : others).slice(0, LIMIT);
  // Creating a second note with a taken title would fail, so that row adds to the existing one
  const showLast = !same || !found.some((n) => n.id === same.id);
  const count = found.length + (showLast ? 1 : 0);
  const choose = (i: number): void => {
    const picked = i < found.length ? found[i] : same;
    if (!picked) onCreate(newTitle);
    else if (picked.id === from?.noteId) onClose();
    else onPick(picked);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') setIndex((i) => (i + 1) % count);
    else if (e.key === 'ArrowUp') setIndex((i) => (i - 1 + count) % count);
    else if (e.key === 'Enter') {
      // not while an input method is composing, nor on rows from an older query
      if (!e.nativeEvent.isComposing && listedFor === search.trim()) choose(index);
    }
    else return;
    e.preventDefault();
  };

  const row = (i: number, icon: React.ReactNode, label: React.ReactNode, color = 'var(--fg-primary)'): React.ReactNode => (
    <button
      key={i}
      type="button"
      onClick={() => choose(i)}
      onMouseEnter={() => setIndex(i)}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs"
      style={{ background: i === index ? 'var(--bg-popup-hover)' : 'transparent', color }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );

  const exitRef = useExitFade<HTMLDivElement>();

  // Shown once, at its final size, instead of growing and jumping when the list arrives
  if (!notes) return null;

  return (
    createPortal(
      // a move sits above the other toasts
      <div ref={exitRef} className="fixed inset-0" style={{ zIndex: from ? 10001 : 1200 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div
          ref={boxRef}
          role="dialog"
          aria-label={what ? `Add ${what} to note` : 'Open a note'}
          onKeyDown={onKeyDown}
          className={`fixed rounded-lg ${from ? 'toast-expand' : 'w-60 motion-popover'}`}
          style={{
            ...(from
              ? { right: window.innerWidth - from.box.right, bottom: window.innerHeight - from.box.bottom, width: moveWidth }
              : position),
            background: 'var(--bg-popup)', border: '1px solid var(--pane-focus)', boxShadow: 'var(--shadow-popup)',
          }}
        >
          <div className="p-1.5">
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={what ? `Add ${what} to…` : 'Open a note…'}
            className="mb-1 w-full rounded-md px-2 py-1 text-xs"
            style={{ background: 'var(--bg-secondary)', border: '1px solid transparent', color: 'var(--fg-primary)' }}
          />
          {found.map((note, i) =>
            note.id === from?.noteId
              ? row(i, null, <span className="flex items-center justify-between gap-2">{note.title}<Check size={13} /></span>, 'var(--fg-secondary)')
              : row(i, null, note.title)
          )}
          <div className="my-1" style={{ borderTop: '1px solid var(--border)' }} />
          {showLast &&
            row(found.length, <Plus size={13} />, <>{same ? (what ? 'Add to' : 'Open') : 'Create'} <strong>{newTitle}</strong></>, 'var(--link-text)')}
          </div>
          {from && (
            <div className="flex min-h-9 items-center gap-2 pl-3.5 pr-1" style={{ borderTop: '1px solid var(--pane-focus)' }}>
              <Check size={15} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--success)' }} />
              <span className="min-w-0 flex-1 truncate text-[13px]">Added to {from.title}</span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[var(--pane-focus)] bg-[var(--bg-popup-hover)] px-2.5 py-0.5 text-xs font-medium hover:brightness-110"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </div>,
      document.body
    )
  );
};

export default QuoteTargetDialog;
