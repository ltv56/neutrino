import React from 'react';
import { Trash } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { sessionOf } from '@/lib/inbox';
import type { InboxItem } from '@/services/inbox';

const BUTTON_CLASS = `h-6 px-2 shrink-0 rounded-md text-xs border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-popup-hover)] transition-colors ${FOCUS_RING_CLASS}`;

export const COPIES_HINT = 'Keep and Move take the newest, the others go to Trash';

interface SortButtonsProps {
  notes: InboxItem[];
  isStack?: boolean;
  /** The Inbox tab has a key for each; the tooltips name it. */
  hasKeys?: boolean;
  tabIndex?: number;
  isMenuOpen: boolean;
  moveRef?: React.Ref<HTMLButtonElement>;
  onKeep: () => void;
  onMove: (anchor: HTMLElement) => void;
  onRemove: () => void;
}

const SortButtons: React.FC<SortButtonsProps> = ({
  notes,
  isStack = false,
  hasKeys = false,
  tabIndex,
  isMenuOpen,
  moveRef,
  onKeep,
  onMove,
  onRemove,
}) => {
  const all = isStack ? ' all' : '';
  const session = sessionOf(notes);
  const withKey = (label: string, key: string): string => (hasKeys ? `${label} (${key})` : label);

  return (
    <>
      <button
        type="button"
        tabIndex={tabIndex}
        data-tooltip={withKey(`Keep${all}${session ? ` in ${session}` : ''}`, 'E')}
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
        data-tooltip={isMenuOpen ? undefined : withKey(`Move${all} to another session`, 'M')}
        onClick={(e) => onMove(e.currentTarget)}
        className={BUTTON_CLASS}
      >
        Move{all}…
      </button>
      <button
        type="button"
        tabIndex={tabIndex}
        aria-label={`Delete${all}`}
        data-tooltip={withKey(`Delete${all}`, 'Del')}
        onClick={onRemove}
        className={`inline-grid h-6 w-6 shrink-0 place-items-center rounded-md text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] ${FOCUS_RING_CLASS}`}
      >
        <Trash size={14} strokeWidth={1.75} />
      </button>
    </>
  );
};

export default SortButtons;
