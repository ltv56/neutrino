import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { useExitFade } from '@/lib/useExitFade';
import { FIND_BUTTON, FIND_INPUT } from './findBarStyles';

interface FindBarProps {
  label: string;
  query: string;
  /** Where the search stands: "2 / 7", "No results". */
  status: string;
  total: number;
  /** A new number gives the focus back to the search text; 0 leaves it where it is. */
  focusRequest: number;
  onQuery: (query: string) => void;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
  /** A Links panel opens over the right side, so the bar moves to the left. */
  side: 'left' | 'right';
  /** Before the search text. */
  start?: React.ReactNode;
  /** A second row. */
  children?: React.ReactNode;
  onKeyDown?: React.KeyboardEventHandler;
}

const FindBar: React.FC<FindBarProps> = ({ label, query, status, total, focusRequest, onQuery, onStep, onClose, side, start, children, onKeyDown }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const exitRef = useExitFade<HTMLDivElement>();

  useEffect(() => {
    if (focusRequest === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  return (
    <div
      ref={exitRef}
      role="search"
      onKeyDown={onKeyDown}
      className="absolute top-2 rounded-lg p-1 text-xs motion-popover origin-top"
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
      <div className="flex items-center gap-0.5">
        {start}
        <input
          ref={inputRef}
          type="text"
          aria-label={label}
          placeholder={label}
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              onStep(e.shiftKey ? -1 : 1);
            } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
              e.preventDefault();
              e.currentTarget.select();
            }
          }}
          className={`${FIND_INPUT} flex-1`}
        />
        <span role="status" className="min-w-16 pr-1.5 text-right whitespace-nowrap tabular-nums text-[var(--fg-secondary)]">
          {status}
        </span>
        <Tooltip content="Previous match (Shift+Enter)" placement="bottom">
          <button type="button" aria-label="Previous match (Shift+Enter)" disabled={total === 0} onClick={() => onStep(-1)} className={FIND_BUTTON}>
            <ChevronUp size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
        <Tooltip content="Next match (Enter)" placement="bottom">
          <button type="button" aria-label="Next match (Enter)" disabled={total === 0} onClick={() => onStep(1)} className={FIND_BUTTON}>
            <ChevronDown size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
        <Tooltip content="Close (Esc)" placement="bottom">
          <button type="button" aria-label="Close (Esc)" onClick={onClose} className={FIND_BUTTON}>
            <X size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
      </div>
      {children}
    </div>
  );
};

export default FindBar;
