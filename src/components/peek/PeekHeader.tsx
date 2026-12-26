import React from 'react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface PeekHeaderProps {
  title: string;
  detail?: string;
  /** Without it there is nothing to open. */
  onOpen?: () => void;
  openKey: string;
}

const PeekHeader: React.FC<PeekHeaderProps> = ({ title, detail, onOpen, openKey }) => (
  <div className="flex shrink-0 items-center gap-2 pb-1.5 pl-1">
    <span className="min-w-0 truncate text-[var(--fg-primary)]">{title}</span>
    {detail && <span className="shrink-0 tabular-nums">{detail}</span>}
    {onOpen && (
      <button
        type="button"
        onClick={onOpen}
        className={`ml-auto flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
      >
        Open
        <kbd className="font-sans text-[11px] text-[var(--fg-tertiary)]">{openKey}</kbd>
      </button>
    )}
  </div>
);

export default PeekHeader;
