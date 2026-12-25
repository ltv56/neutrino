import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import MoveToSessionMenu from '@/components/notes/MoveToSessionMenu';
import type { ToastType } from '@/components/ui/Toast';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useToast } from '@/contexts/ToastContext';
import { formatAgo } from '@/lib/home';
import {
  inboxKey,
  inboxRows,
  notesOf,
  selectedIndex,
  sessionIdOf,
  sessionOf,
  sortAll,
  STACK_STEP,
  withCopies,
  type InboxAction,
  type InboxRow,
  type InboxView,
  type Selected,
} from '@/lib/inbox';
import { inboxView, setInboxView } from '@/lib/inboxView';
import { isEditableEventTarget, OVERLAYS } from '@/lib/pdfShortcuts';
import { inboxService, type InboxItem } from '@/services/inbox';
import { moveNote } from '@/services/noteMove';
import { noteService } from '@/services/notes';
import { trashService } from '@/services/trash';
import InboxListRow from './InboxListRow';
import { useInboxItems } from './useInboxItems';

const TOAST_MS = 8000;

interface Sorted {
  message: string;
  type?: ToastType;
}

const words = (...parts: (string | null)[]): string => parts.filter(Boolean).join(' ');

const trashOne = async (id: string): Promise<() => Promise<void>> => {
  await noteService.delete(id);
  // closes its tab
  window.dispatchEvent(new CustomEvent('note-deleted', { detail: { noteId: id } }));
  return () => trashService.restore(id);
};

const VIEWS: { view: InboxView; label: string; hint: string }[] = [
  { view: 'stacks', label: 'Stacks', hint: 'One row for each source' },
  { view: 'list', label: 'List', hint: 'Every note, by source' },
];

// The tab is unmounted while another one is shown; opening a note must not lose the place in the list.
let remembered: Selected = { id: '', index: 0 };
let rememberedShown: ReadonlyMap<string, number> = new Map();

const copiesNote = (row: InboxRow): string | null => {
  const count = notesOf(row).reduce((sum, { copies }) => sum + copies.length, 0);
  return count > 0 ? `· ${count} older ${count === 1 ? 'copy' : 'copies'} to Trash` : null;
};

interface InboxTabProps {
  isFocused: boolean;
}

const InboxTab: React.FC<InboxTabProps> = ({ isFocused }) => {
  const { items, error } = useInboxItems();
  const toast = useToast();
  const [view, setView] = useState(inboxView);
  const [shown, setShown] = useState(rememberedShown);
  const [selected, setSelected] = useState(remembered);
  const [menu, setMenu] = useState<{ row: InboxRow; anchor: HTMLElement } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const moveRef = useRef<HTMLButtonElement>(null);
  const isBusy = useRef(false);
  const undos = useRef<(() => Promise<void>)[]>([]);
  const dismissToast = useRef<() => void>(() => {});

  const rows = inboxRows(items ?? [], shown, view);
  const at = selectedIndex(rows.map(({ id }) => id), selected);
  const current: InboxRow | undefined = rows[at];

  const select = (id: string, index: number): void => {
    remembered = { id, index };
    setSelected(remembered);
  };

  // by id: a menu can hold a row of an older list
  const indexOf = (row: InboxRow): number => selectedIndex(rows.map(({ id }) => id), { id: row.id, index: at });

  const show = (stackId: string, count: number): void => {
    rememberedShown = new Map(shown).set(stackId, count);
    setShown(rememberedShown);
  };

  const fail = (what: string, err: unknown): void => {
    console.error(`${what}:`, err);
    toast.error(`${what}: ${err instanceof Error ? err.message : String(err)}`);
  };

  /** One at a time: a second key press would sort the same note again. */
  const run = async (failed: string, action: () => Promise<void>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    try {
      await action();
    } catch (err) {
      fail(failed, err);
    } finally {
      isBusy.current = false;
    }
  };

  /** `sortOne` sorts one note and gives back its undo. */
  const sort = (
    row: InboxRow,
    failed: string,
    describe: (what: string) => Sorted,
    sortOne: (item: InboxItem) => Promise<() => Promise<void>>
  ): Promise<void> => {
    const index = indexOf(row);
    const notes = notesOf(row);
    select(row.id, index);
    return run(failed, async () => {
      const { count, undo } = await sortAll(notes, withCopies(sortOne, trashOne));
      const all = notes.length === 1 ? '' : `${notes.length} notes`;
      const { message, type = 'success' } = describe(count < notes.length ? `${count} of ${all}` : all);
      const takeBack = async (): Promise<void> => {
        if (!undos.current.includes(takeBack)) return;
        undos.current = undos.current.filter((other) => other !== takeBack);
        dismiss();
        await undo();
        select(row.id, index);
      };
      undos.current.push(takeBack);
      // one toast is enough for a whole row of key presses
      dismissToast.current();
      const dismiss = toast.showToast(message, type, TOAST_MS, {
        label: 'Undo',
        onClick: () => void run('Could not undo', takeBack),
      });
      dismissToast.current = dismiss;
    });
  };

  const keepOne = async ({ id }: InboxItem): Promise<() => Promise<void>> => {
    await inboxService.keep(id);
    return () => inboxService.putBack(id);
  };

  const keep = (row: InboxRow): Promise<void> => {
    const session = sessionOf(notesOf(row));
    return sort(row, 'Could not keep the note', (what) => ({ message: words('Kept', what, session && `in ${session}`, copiesNote(row)) }), keepOne);
  };

  const move = (row: InboxRow, sessionId: string): Promise<void> => {
    let to = '';
    return sort(row, 'Could not move the note', (what) => ({ message: words('Moved', what, to && `to ${to}`, copiesNote(row)) }), async (item) => {
      // a stack can have notes that are there already
      if (item.session_id === sessionId) {
        to ||= item.session_title ?? '';
        return keepOne(item);
      }
      const { session, undo } = await moveNote(item.id, sessionId);
      to = session;
      return undo;
    });
  };

  const remove = (row: InboxRow): Promise<void> =>
    sort(row, 'Could not delete the note', (what) => ({ message: words('Moved', what, 'to Trash'), type: 'trash' }), ({ id }) => trashOne(id));

  /** Opens a note, opens or closes a stack, or shows more of it. */
  const open = (row: InboxRow): void => {
    const index = indexOf(row);
    if (row.kind === 'more') {
      const stackId = row.id.replace(/^more:/, 'stack:');
      show(stackId, (shown.get(stackId) ?? 0) + STACK_STEP);
      // the first of the notes that come in is where the button was
      select('', index);
      return;
    }
    select(row.id, index);
    if (row.kind === 'stack') show(row.id, row.isOpen ? 0 : STACK_STEP);
    else {
      const { id: noteId, title } = row.item;
      window.dispatchEvent(new CustomEvent('workspace:open-note', { detail: { noteId, title } }));
    }
  };

  const step = (by: 1 | -1): void => {
    const next = rows[at + by];
    if (next) select(next.id, at + by);
  };

  const onAction = (action: InboxAction): void => {
    if (action === 'undo') {
      const last = undos.current.at(-1);
      if (last) void run('Could not undo', last);
      return;
    }
    if (!current) return;
    if (action === 'next') step(1);
    else if (action === 'previous') step(-1);
    else if (action === 'open') open(current);
    // Keys sort one note at a time: a fast row of presses must not take a whole stack
    else if (current.kind !== 'note') {
      if (current.kind === 'more' || !current.isOpen) open(current);
    } else if (action === 'keep') void keep(current);
    else if (action === 'delete') void remove(current);
    else if (moveRef.current) setMenu({ row: current, anchor: moveRef.current });
  };
  const onActionRef = useRef(onAction);
  useLayoutEffect(() => {
    onActionRef.current = onAction;
  });

  // Like the PDF pane: keys work without a click into the list, but not from text or another part of the app
  useEffect(() => {
    if (!isFocused) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || isEditableEventTarget(target) || document.querySelector(OVERLAYS)) return;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      const action = inboxKey(e);
      // Enter on a button presses that button
      if (!action || (action === 'open' && target?.closest('button'))) return;
      e.preventDefault();
      onActionRef.current(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocused]);

  // The button that opened this tab must not keep the keys; a keyboard user on the tab strip stays there.
  useEffect(() => {
    const takeKeys = (): void => (rowRef.current ?? rootRef.current)?.focus();
    if (isFocused && !document.activeElement?.matches('[role="tab"]:focus-visible')) takeKeys();
    // asked for again while it is open
    window.addEventListener('workspace:open-inbox', takeKeys);
    return () => window.removeEventListener('workspace:open-inbox', takeKeys);
    // isFocused counts only when the tab opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentId = current?.id;
  // A note that comes in on top must not push the selection to another one. Only when the list changes:
  // Undo selects a note just before it is back.
  useEffect(() => {
    if (currentId) select(currentId, at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useEffect(() => {
    // the other pane can be in use without having the focus
    if (!isFocused) return;
    const active = document.activeElement;
    if (active === document.body || rootRef.current?.contains(active)) rowRef.current?.focus();
  }, [currentId, isFocused]);

  const now = new Date();
  const count = items?.length ?? 0;

  return (
    <div ref={rootRef} tabIndex={-1} className="flex h-full flex-col overflow-hidden outline-none">
      <div
        className="flex shrink-0 items-baseline gap-2 px-5 py-3"
        style={{ borderBottom: '1px solid var(--border-light)' }}
      >
        <h1 className="text-[15px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
          Inbox
        </h1>
        {count > 0 && (
          <>
            <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
              {count} to sort
            </span>
            <div role="group" aria-label="Show as" className="-my-1 ml-auto flex gap-0.5 self-center">
              {VIEWS.map(({ view: other, label, hint }) => (
                <button
                  key={other}
                  type="button"
                  aria-pressed={view === other}
                  data-tooltip={hint}
                  onClick={() => {
                    setInboxView(other);
                    setView(other);
                  }}
                  className={`h-6 rounded-md px-2 text-xs transition-colors ${FOCUS_RING_CLASS} ${view === other ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="custom-scrollbar @container flex-1 overflow-y-auto px-2 pb-5 pt-2">
        {error && (
          <div className="px-3 py-2 text-xs" style={{ color: 'var(--danger)' }}>
            Could not load Inbox: {error}
          </div>
        )}
        {items?.length === 0 && (
          <div className="px-3 py-12 text-center text-xs" style={{ color: 'var(--fg-tertiary)' }}>
            <div>Inbox is empty</div>
            <div className="mt-1">Text saved from other apps and quick notes wait here until you sort them.</div>
          </div>
        )}
        <ul>
          {rows.map((row, index) => {
            const isSelected = index === at;
            const heading = row.kind === 'note' ? row.heading : undefined;
            const previous = rows[index - 1];
            const isFirstInStack = previous?.kind === 'stack' && previous.isOpen;
            return (
              <React.Fragment key={row.id}>
                {heading && (
                  <li className={`flex items-baseline gap-2 px-3 pb-1.5 text-xs text-[var(--fg-tertiary)] ${index === 0 ? 'pt-2' : 'pt-7'}`}>
                    <h2 className="truncate text-sm font-semibold text-[var(--fg-primary)]">{heading.source}</h2>
                    <span className="tabular-nums">{heading.items.length}</span>
                    <span className="ml-auto shrink-0">{formatAgo(heading.items[0].saved_at, now)}</span>
                  </li>
                )}
                <InboxListRow
                  row={row}
                  now={now}
                  isSelected={isSelected}
                  hasLine={index > 0 && !heading && !isFirstInStack}
                  isMenuOpen={menu?.row.id === row.id}
                  rowRef={isSelected ? rowRef : undefined}
                  moveRef={isSelected ? moveRef : undefined}
                  onOpen={() => open(row)}
                  onKeep={() => void keep(row)}
                  onRemove={() => void remove(row)}
                  onMove={(anchor) => {
                    select(row.id, index);
                    setMenu(menu ? null : { row, anchor });
                  }}
                />
              </React.Fragment>
            );
          })}
        </ul>
      </div>

      {menu && (
        <MoveToSessionMenu
          anchor={menu.anchor}
          sessionId={sessionIdOf(notesOf(menu.row))}
          onPick={(sessionId) => {
            setMenu(null);
            void move(menu.row, sessionId);
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
};

export default InboxTab;
