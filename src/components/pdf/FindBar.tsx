import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { PdfFind } from '@/hooks/usePdfFind';
import { useExitFade } from '@/lib/useExitFade';

interface FindBarProps {
  find: PdfFind;
  /** The Links panel opens over the right side, so the bar moves to the left. */
  side: 'left' | 'right';
}

const button = `w-6 h-6 grid place-items-center rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer ${FOCUS_RING_CLASS}`;

const resultText = ({ query, total, position, isScanning, hasText }: PdfFind): string => {
  if (!hasText) return 'No text in this PDF';
  if (query.trim() === '') return '';
  if (total > 0) return `${position || '–'} / ${total}`;
  return isScanning ? '' : 'No results';
};

const FindBar: React.FC<FindBarProps> = ({ find, side }) => {
  const { focusRequest, query, total, setQuery, step, close } = find;
  const inputRef = useRef<HTMLInputElement>(null);
  const exitRef = useExitFade<HTMLDivElement>();

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  return (
    <div
      ref={exitRef}
      role="search"
      className="absolute top-2 flex items-center gap-0.5 rounded-lg p-1 text-xs motion-popover origin-top"
      style={{
        [side]: 20,
        maxWidth: 'calc(100% - 40px)',
        // above the comment cards (1000)
        zIndex: 1050,
        backgroundColor: 'var(--bg-popup)',
        border: '1px solid var(--pane-focus)',
        boxShadow: 'var(--shadow-popup)',
      }}
    >
      <input
        ref={inputRef}
        type="text"
        aria-label="Find in PDF"
        placeholder="Find in PDF"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
            e.preventDefault();
            e.currentTarget.select();
          }
        }}
        className="w-40 min-w-0 h-6 px-1.5 border-0 bg-transparent text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none"
      />
      <span role="status" className="min-w-16 pr-1.5 text-right whitespace-nowrap tabular-nums text-[var(--fg-secondary)]">
        {resultText(find)}
      </span>
      <Tooltip content="Previous match (Shift+Enter)" placement="bottom">
        <button type="button" aria-label="Previous match (Shift+Enter)" disabled={total === 0} onClick={() => step(-1)} className={button}>
          <ChevronUp size={14} strokeWidth={1.75} />
        </button>
      </Tooltip>
      <Tooltip content="Next match (Enter)" placement="bottom">
        <button type="button" aria-label="Next match (Enter)" disabled={total === 0} onClick={() => step(1)} className={button}>
          <ChevronDown size={14} strokeWidth={1.75} />
        </button>
      </Tooltip>
      <Tooltip content="Close (Esc)" placement="bottom">
        <button type="button" aria-label="Close (Esc)" onClick={close} className={button}>
          <X size={14} strokeWidth={1.75} />
        </button>
      </Tooltip>
    </div>
  );
};

export default FindBar;
