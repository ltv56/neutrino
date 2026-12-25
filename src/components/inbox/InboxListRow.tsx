import React from 'react';
import { Trash } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { formatAgo } from '@/lib/home';
import { notesOf, sessionOf, shownLines, sourceOf, STACK_STEP, type InboxRow } from '@/lib/inbox';

const BUTTON_CLASS = `h-6 px-2 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-popup-hover)] transition-colors ${FOCUS_RING_CLASS}`;
// under 520px: on a line of their own in the selected row, over the end of the text in another one
const NARROW_ACTIONS = {
  selected: 'flex',
  other:
    'hidden group-hover:flex @max-[519px]:absolute @max-[519px]:inset-y-0 @max-[519px]:right-0 @max-[519px]:rounded-r-md @max-[519px]:bg-[var(--bg-tertiary)] @max-[519px]:px-3',
};

interface InboxListRowProps {
  row: InboxRow;
  now: Date;
  isSelected: boolean;
  /** A line between it and the row above. */
  hasLine: boolean;
  isMenuOpen: boolean;
  rowRef?: React.Ref<HTMLButtonElement>;
  moveRef?: React.Ref<HTMLButtonElement>;
  onOpen: () => void;
  onKeep: () => void;
  onMove: (anchor: HTMLElement) => void;
  onRemove: () => void;
}

const InboxListRow: React.FC<InboxListRowProps> = ({
  row,
  now,
  isSelected,
  hasLine,
  isMenuOpen,
  rowRef,
  moveRef,
  onOpen,
  onKeep,
  onMove,
  onRemove,
}) => {
  const tabIndex = isSelected ? 0 : -1;
  const notes = notesOf(row);
  const all = row.kind === 'stack' ? ' all' : '';
  const session = notes.length > 0 ? sessionOf(notes) : null;
  const isAlone = row.kind === 'note' && row.isAlone;
  const copies = row.kind === 'note' ? row.item.copies.length : 0;

  const text = (): React.ReactNode => {
    if (row.kind === 'more') {
      return (
        <span className="text-[13px] text-[var(--fg-tertiary)]">
          {row.left > STACK_STEP ? `Show ${STACK_STEP} more of ${row.left}` : `Show ${row.left} more`}
        </span>
      );
    }
    const lines = shownLines(notes[0]);
    if (row.kind === 'stack') {
      return (
        <>
          <span className="block truncate text-sm font-medium text-[var(--fg-primary)]">{row.source}</span>
          {!row.isOpen && <span className="mt-0.5 block truncate text-xs text-[var(--fg-tertiary)]">{lines[0]}</span>}
        </>
      );
    }
    return isSelected ? (
      <span className="line-clamp-3 whitespace-pre-line break-words text-sm text-[var(--fg-primary)]">{lines.join('\n')}</span>
    ) : (
      <span className="block truncate text-sm text-[var(--fg-secondary)]">{lines[0]}</span>
    );
  };

  return (
    <li
      aria-current={isSelected || undefined}
      className={`group relative flex min-h-[46px] items-center gap-x-4 gap-y-2 rounded-md px-3 transition-colors ${row.kind === 'stack' ? 'py-3.5' : 'py-2.5'} ${row.kind === 'more' || (row.kind === 'note' && row.isInStack) ? 'ml-4' : ''} ${isSelected ? 'bg-[var(--bg-active)] @max-[519px]:flex-wrap' : 'hover:bg-[var(--bg-tertiary)]'} ${hasLine ? 'before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-[var(--border-light)]' : ''}`}
    >
      <button
        ref={rowRef}
        type="button"
        tabIndex={tabIndex}
        aria-expanded={row.kind === 'stack' ? row.isOpen : undefined}
        onClick={onOpen}
        // the whole row is pressed; the actions lie above it
        className={`min-w-0 flex-1 text-left outline-none after:absolute after:inset-0 ${isSelected ? '@max-[519px]:basis-full' : ''}`}
      >
        {text()}
        {isAlone && sourceOf(row.item) && (
          <span className="mt-0.5 block truncate text-xs text-[var(--fg-tertiary)]">{sourceOf(row.item)}</span>
        )}
      </button>

      {copies > 0 && (
        <span
          className="z-10 shrink-0 text-xs tabular-nums text-[var(--fg-tertiary)]"
          data-tooltip="Keep and Move take the newest, the others go to Trash"
        >
          {copies + 1} copies
        </span>
      )}
      {(row.kind === 'stack' || isAlone) && (
        <span className={`shrink-0 text-xs text-[var(--fg-tertiary)] ${isSelected ? 'hidden' : 'group-hover:hidden'}`}>
          {formatAgo(notes[0].saved_at, now)}
        </span>
      )}
      {row.kind !== 'more' && (
        <div className={`z-10 shrink-0 items-center gap-1.5 ${NARROW_ACTIONS[isSelected ? 'selected' : 'other']}`}>
          <button
            type="button"
            tabIndex={tabIndex}
            data-tooltip={`Keep${all}${session ? ` in ${session}` : ''}${all ? '' : ' (E)'}`}
            onClick={onKeep}
            className={BUTTON_CLASS}
          >
            Keep{all}
          </button>
          <button
            ref={moveRef}
            type="button"
            tabIndex={tabIndex}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            data-tooltip={isMenuOpen ? undefined : `Move${all} to another session${all ? '' : ' (M)'}`}
            onClick={(e) => onMove(e.currentTarget)}
            className={BUTTON_CLASS}
          >
            Move{all}…
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            aria-label={`Delete${all}`}
            data-tooltip={all ? 'Delete all' : 'Delete (Del)'}
            onClick={onRemove}
            className={`inline-grid h-6 w-6 shrink-0 place-items-center rounded-md text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] ${FOCUS_RING_CLASS}`}
          >
            <Trash size={14} strokeWidth={1.75} />
          </button>
        </div>
      )}
      {row.kind === 'stack' && (
        <span className="shrink-0 rounded-full bg-[var(--bg-tertiary)] px-2 py-px text-xs tabular-nums text-[var(--fg-secondary)]">
          {row.items.length}
        </span>
      )}
    </li>
  );
};

export default InboxListRow;
