import React, { useState } from 'react';
import MoveToSessionMenu from '@/components/notes/MoveToSessionMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { formatAgo } from '@/lib/home';
import { shownLines, sourceOf, upNext } from '@/lib/inbox';
import type { InboxItem } from '@/services/inbox';
import SortButtons, { COPIES_HINT } from './SortButtons';
import { useInboxItems } from './useInboxItems';
import { useSortNotes } from './useSortNotes';

const QUIET_CLASS = `rounded text-xs text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`;

// Home is unmounted while another tab is shown
let rememberedSkips: string[] = [];

/** One Inbox note at a time, for Home. Nothing when the Inbox is empty. */
const InboxCard: React.FC = () => {
  const { items } = useInboxItems();
  const sorting = useSortNotes();
  const [skipped, setSkipped] = useState(rememberedSkips);
  const [menu, setMenu] = useState<{ item: InboxItem; anchor: HTMLElement } | null>(null);

  const item = upNext(items ?? [], skipped);
  if (!items || !item) return null;

  const skip = (): void => {
    rememberedSkips = [...rememberedSkips.filter((id) => id !== item.id), item.id];
    setSkipped(rememberedSkips);
  };
  // after Undo the note is shown, also when it was skipped once
  const showAgain = ({ id }: InboxItem) => (): void => {
    rememberedSkips = rememberedSkips.filter((other) => other !== id);
    setSkipped(rememberedSkips);
  };
  const source = sourceOf(item);

  return (
    <section>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h2 className="text-[11px] font-medium uppercase tracking-wider text-[var(--fg-tertiary)]">
          Inbox · {items.length} to sort
        </h2>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('workspace:open-inbox'))}
          className={QUIET_CLASS}
        >
          See all
        </button>
      </div>
      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-3">
        <div className="flex text-xs text-[var(--fg-tertiary)]">
          {source && <span className="truncate">{source}</span>}
          <span
            className="shrink-0 whitespace-pre tabular-nums"
            data-tooltip={item.copies.length > 0 ? COPIES_HINT : undefined}
          >
            {source && ' · '}
            {item.copies.length > 0 ? `${item.copies.length + 1} copies` : formatAgo(item.saved_at)}
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('workspace:open-note', { detail: { noteId: item.id, title: item.title } })
            )
          }
          // four lines high, also for a short note: the buttons must not move from one note to the next
          className={`mt-2 block h-20 w-full rounded text-left text-[13px] leading-5 text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
        >
          <span className="line-clamp-4 h-full whitespace-pre-line break-words">{shownLines(item).join('\n')}</span>
        </button>
        <div className="mt-2.5 flex items-center gap-1.5">
          <SortButtons
            notes={[item]}
            isMenuOpen={menu !== null}
            onKeep={() => void sorting.keep([item], showAgain(item))}
            onMove={(anchor) => setMenu(menu ? null : { item, anchor })}
            onRemove={() => void sorting.remove([item], showAgain(item))}
          />
          {items.length > 1 && (
            <button
              type="button"
              data-tooltip="Leave it in the Inbox and show the next one"
              onClick={skip}
              className={`ml-auto h-6 px-1.5 ${QUIET_CLASS}`}
            >
              Skip
            </button>
          )}
        </div>
      </div>
      {menu && (
        <MoveToSessionMenu
          anchor={menu.anchor}
          sessionId={menu.item.session_id}
          onPick={(sessionId) => {
            setMenu(null);
            void sorting.move([menu.item], sessionId, showAgain(menu.item));
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  );
};

export default InboxCard;
