import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { PageCitation } from '@/lib/citations/citedAt';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import CitationCard from './CitationCard';
import DockFrame from './DockFrame';

interface CitedPaperProps {
  cited: PageCitation[];
  onShowReference: () => void;
  onClose: () => void;
}

const nothing = (): void => {};

const CloseButton: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <button
    type="button"
    aria-label="Close cited paper"
    data-tooltip="Close (Esc)"
    onClick={onClose}
    className={`grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--fg-tertiary)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
  >
    <X size={13} strokeWidth={1.75} />
  </button>
);

/** The cited paper as a card in the comment column. Unlike a comment it stays until it is closed or another is clicked. */
export const CitedPaperCard: React.FC<CitedPaperProps & { onHeight: (height: number) => void }> = ({
  cited,
  onShowReference,
  onClose,
  onHeight,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = rootRef.current;
    if (!card) return;
    const observer = new ResizeObserver(() => onHeight(card.offsetHeight));
    observer.observe(card);
    return () => observer.disconnect();
  }, [onHeight]);

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Cited paper"
      data-cited-paper
      className="rounded-xl p-3 text-xs leading-normal"
      style={{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid color-mix(in srgb, var(--fg-primary) 7%, transparent)',
        color: 'var(--fg-primary)',
      }}
    >
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium" style={{ color: 'var(--fg-tertiary)' }}>
        Cited paper
        <CloseButton onClose={onClose} />
      </div>
      <CitationCard cited={cited} onDone={nothing} onReady={nothing} onShowReference={onShowReference} />
    </div>
  );
};

/** The same under the page, for a pane too narrow for the column. */
export const CitedPaperDock: React.FC<CitedPaperProps> = ({ cited, onShowReference, onClose }) => (
  <DockFrame title="Cited paper" end={<CloseButton onClose={onClose} />}>
    <div role="region" aria-label="Cited paper" data-cited-paper className="px-2 pb-1.5 text-xs leading-normal" style={{ color: 'var(--fg-primary)' }}>
      <CitationCard cited={cited} isWide onDone={nothing} onReady={nothing} onShowReference={onShowReference} />
    </div>
  </DockFrame>
);
