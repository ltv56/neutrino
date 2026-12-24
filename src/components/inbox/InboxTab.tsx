import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trash } from 'lucide-react';
import MoveToSessionMenu from '@/components/notes/MoveToSessionMenu';
import type { ToastType } from '@/components/ui/Toast';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useToast } from '@/contexts/ToastContext';
import { formatAgo } from '@/lib/home';
import { inboxKey, selectedIndex, type InboxAction, type Selected } from '@/lib/inbox';
import { isEditableEventTarget, OVERLAYS } from '@/lib/pdfShortcuts';
import { stripMarkdown } from '@/lib/stripMarkdown';
import { inboxService, type InboxItem } from '@/services/inbox';
import { moveNote } from '@/services/noteMove';
import { noteService } from '@/services/notes';
import { trashService } from '@/services/trash';
import { useInboxItems } from './useInboxItems';

const BUTTON_CLASS = `h-6 px-2 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-popup-hover)] transition-colors ${FOCUS_RING_CLASS}`;
const TOAST_MS = 8000;

interface Sorted {
  message: string;
  type?: ToastType;
  undo: () => Promise<void>;
}

// The tab is unmounted while another one is shown; opening a note must not lose the place in the list.
let remembered: Selected = { id: '', index: 0 };

const shownText = ({ note_type, text, title }: InboxItem): string =>
  (note_type === 'capture' ? text : stripMarkdown(text)) || title;

const sourceOf = ({ note_type, source }: InboxItem): string | null =>
  source ?? (note_type === 'quick-capture' ? 'Quick note' : null);

interface InboxTabProps {
  isFocused: boolean;
}

const InboxTab: React.FC<InboxTabProps> = ({ isFocused }) => {
  const { items, error } = useInboxItems();
  const toast = useToast();
  const [selected, setSelected] = useState(remembered);
  const [menu, setMenu] = useState<{ item: InboxItem; anchor: HTMLElement } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const moveRef = useRef<HTMLButtonElement>(null);
  const isBusy = useRef(false);
  const undos = useRef<(() => Promise<void>)[]>([]);
  const dismissToast = useRef<() => void>(() => {});

  const list = items ?? [];
  const at = selectedIndex(list.map(({ id }) => id), selected);
  const current: InboxItem | undefined = list[at];

  const select = (id: string, index: number): void => {
    remembered = { id, index };
    setSelected(remembered);
  };

  // by id: a menu can hold an item of an older list
  const indexOf = (item: InboxItem): number => selectedIndex(list.map(({ id }) => id), { id: item.id, index: at });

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

  const sort = (item: InboxItem, failed: string, action: () => Promise<Sorted>): Promise<void> => {
    const index = indexOf(item);
    select(item.id, index);
    return run(failed, async () => {
      const { message, type = 'success', undo } = await action();
      const takeBack = async (): Promise<void> => {
        if (!undos.current.includes(takeBack)) return;
        undos.current = undos.current.filter((other) => other !== takeBack);
        dismiss();
        await undo();
        select(item.id, index);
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

  const keep = (item: InboxItem): Promise<void> =>
    sort(item, 'Could not keep the note', async () => {
      await inboxService.keep(item.id);
      return {
        message: item.session_title ? `Kept in ${item.session_title}` : 'Kept',
        undo: () => inboxService.putBack(item.id),
      };
    });

  const move = (item: InboxItem, sessionId: string): Promise<void> =>
    sort(item, 'Could not move the note', async () => {
      const { session, undo } = await moveNote(item.id, sessionId);
      return { message: `Moved to ${session}`, undo };
    });

  const remove = (item: InboxItem): Promise<void> =>
    sort(item, 'Could not delete the note', async () => {
      await noteService.delete(item.id);
      // closes its tab
      window.dispatchEvent(new CustomEvent('note-deleted', { detail: { noteId: item.id } }));
      return { message: 'Moved to Trash', type: 'trash', undo: () => trashService.restore(item.id) };
    });

  const open = (item: InboxItem): void => {
    select(item.id, indexOf(item));
    window.dispatchEvent(new CustomEvent('workspace:open-note', { detail: { noteId: item.id, title: item.title } }));
  };

  const step = (by: 1 | -1): void => {
    const next = list[at + by];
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
    else if (action === 'keep') void keep(current);
    else if (action === 'delete') void remove(current);
    else if (moveRef.current) setMenu({ item: current, anchor: moveRef.current });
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

  return (
    <div ref={rootRef} tabIndex={-1} className="flex h-full flex-col overflow-hidden outline-none">
      <div
        className="flex shrink-0 items-baseline gap-2 px-5 py-3"
        style={{ borderBottom: '1px solid var(--border-light)' }}
      >
        <h1 className="text-[15px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
          Inbox
        </h1>
        {list.length > 0 && (
          <span className="text-xs tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {list.length} to sort
          </span>
        )}
      </div>

      <div className="custom-scrollbar @container flex-1 overflow-y-auto px-2 py-1.5">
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
        <ul className="flex flex-col gap-px">
          {list.map((item, index) => {
            const isSelected = index === at;
            const tabIndex = isSelected ? 0 : -1;
            const source = sourceOf(item);
            return (
              <li
                key={item.id}
                aria-current={isSelected || undefined}
                className={`group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-md px-3 py-2 transition-colors ${isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-tertiary)]'}`}
              >
                <button
                  ref={isSelected ? rowRef : undefined}
                  type="button"
                  tabIndex={tabIndex}
                  onClick={() => open(item)}
                  // the whole row opens the note; the actions lie above it
                  className="min-w-0 text-left outline-none after:absolute after:inset-0"
                >
                  <span className="line-clamp-2 break-words text-[13px] leading-snug" style={{ color: 'var(--fg-primary)' }}>
                    {shownText(item)}
                  </span>
                </button>
                {/* in a narrow pane the actions share this line */}
                <div
                  className={`col-start-1 mt-1 flex min-w-0 text-xs ${isSelected ? '@max-[519px]:pr-36' : '@max-[519px]:group-hover:pr-36'}`}
                  style={{ color: 'var(--fg-tertiary)' }}
                >
                  {source && (
                    <>
                      <span className="truncate">{source}</span>
                      <span className="shrink-0 whitespace-pre"> · </span>
                    </>
                  )}
                  {item.session_title && (
                    <>
                      <span className="max-w-[40%] shrink-0 truncate">in {item.session_title}</span>
                      <span className="shrink-0 whitespace-pre"> · </span>
                    </>
                  )}
                  <span className="shrink-0 tabular-nums">{formatAgo(item.saved_at, now)}</span>
                </div>
                <div
                  className={`z-10 col-start-2 row-span-2 row-start-1 flex items-center gap-1.5 group-focus-within:opacity-100 group-hover:opacity-100 @max-[519px]:absolute @max-[519px]:-bottom-1 @max-[519px]:right-0 @min-[520px]:relative ${isSelected ? '' : 'opacity-0'}`}
                >
                  <button
                    type="button"
                    tabIndex={tabIndex}
                    data-tooltip={item.session_title ? `Keep in ${item.session_title} (E)` : 'Keep (E)'}
                    onClick={() => void keep(item)}
                    className={BUTTON_CLASS}
                  >
                    Keep
                  </button>
                  <button
                    ref={isSelected ? moveRef : undefined}
                    type="button"
                    tabIndex={tabIndex}
                    aria-haspopup="menu"
                    aria-expanded={menu?.item.id === item.id}
                    data-tooltip={menu ? undefined : 'Move to another session (M)'}
                    onClick={(e) => {
                      select(item.id, index);
                      setMenu(menu ? null : { item, anchor: e.currentTarget });
                    }}
                    className={BUTTON_CLASS}
                  >
                    Move…
                  </button>
                  <button
                    type="button"
                    tabIndex={tabIndex}
                    aria-label="Delete"
                    data-tooltip="Delete (Del)"
                    onClick={() => void remove(item)}
                    className={`inline-grid h-6 w-6 shrink-0 place-items-center rounded-md text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] ${FOCUS_RING_CLASS}`}
                  >
                    <Trash size={14} strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {menu && (
        <MoveToSessionMenu
          anchor={menu.anchor}
          sessionId={menu.item.session_id}
          onPick={(sessionId) => {
            setMenu(null);
            void move(menu.item, sessionId);
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
};

export default InboxTab;
