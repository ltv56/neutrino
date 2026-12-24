import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import FindBar from '@/components/common/FindBar';
import { FIND_BUTTON, FIND_INPUT } from '@/components/common/findBarStyles';
import Tooltip from '@/components/common/Tooltip';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { NoteFind } from '@/hooks/useNoteFind';

interface NoteFindBarProps {
  find: NoteFind;
  /** Off in reading mode, where the note cannot change. */
  canReplace: boolean;
  side: 'left' | 'right';
}

const action = `h-6 px-2 rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-popup-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer ${FOCUS_RING_CLASS}`;

const NoteFindBar: React.FC<NoteFindBarProps> = ({ find, canReplace, side }) => {
  const { isReplacing, focusRequest, total } = find;
  const replacementRef = useRef<HTMLInputElement>(null);
  const toggleLabel = isReplacing ? 'Hide replace' : 'Replace (Ctrl+H)';
  const Chevron = isReplacing ? ChevronDown : ChevronRight;

  useEffect(() => {
    if (focusRequest.field !== 'replacement') return;
    replacementRef.current?.focus();
    replacementRef.current?.select();
  }, [focusRequest]);

  // Focus is in the bar after a replacement, where the browser would only undo typing
  const handleUndo = (e: React.KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return;
    if (find.undoReplace(key === 'y' || e.shiftKey)) e.preventDefault();
  };

  return (
    <FindBar
      label="Find in note"
      query={find.query}
      status={find.status}
      total={total}
      focusRequest={focusRequest.field === 'query' ? focusRequest.count : 0}
      onQuery={find.setQuery}
      onStep={find.step}
      onClose={find.close}
      side={side}
      onKeyDown={handleUndo}
      start={
        canReplace && (
          <Tooltip content={toggleLabel} placement="bottom">
            <button
              type="button"
              aria-label={toggleLabel}
              aria-expanded={isReplacing}
              onClick={() => find.setReplacing(!isReplacing)}
              className={FIND_BUTTON}
            >
              <Chevron size={14} strokeWidth={1.75} />
            </button>
          </Tooltip>
        )
      }
    >
      {isReplacing && (
        <div className="flex items-center gap-0.5 mt-1 pt-1 pl-[26px] border-t border-[var(--pane-focus)]">
          <input
            ref={replacementRef}
            type="text"
            aria-label="Replace with"
            placeholder="Replace with"
            spellCheck={false}
            autoComplete="off"
            value={find.replacement}
            onChange={(e) => find.setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.key !== 'Enter') return;
              e.preventDefault();
              find.replace();
            }}
            className={`${FIND_INPUT} flex-1`}
          />
          <Tooltip content="Replace this one (Enter)" placement="bottom">
            <button type="button" disabled={total === 0} onClick={find.replace} className={action}>
              Replace
            </button>
          </Tooltip>
          <Tooltip content="Accents must match; quotes and links stay as they are" placement="bottom">
            <button type="button" disabled={total === 0} onClick={find.replaceAll} className={action}>
              All
            </button>
          </Tooltip>
        </div>
      )}
    </FindBar>
  );
};

export default NoteFindBar;
