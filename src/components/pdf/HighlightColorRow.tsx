import React from 'react';
import { moveMenuFocus } from '@/lib/menuKeys';
import { displayHighlightColor, DEFAULT_HIGHLIGHT_COLOR } from '@/constants/highlight';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import { colorLabel, shownColors } from '@/lib/highlightColors';
import { isCommentOnly, isFigure } from '@/lib/comments';
import type { Highlight } from '@/types';

interface HighlightColorRowProps {
  highlight: Highlight;
  onPick: (color: string) => void;
}

/** The colors of a highlight, as the first row of its menu. Nothing for a comment or figure, which have none. */
const HighlightColorRow: React.FC<HighlightColorRowProps> = ({ highlight, onPick }) => {
  const preferences = useHighlightColors();
  if (isCommentOnly(highlight) || isFigure(highlight)) return null;
  const current = (highlight.metadata?.color ?? DEFAULT_HIGHLIGHT_COLOR).toLowerCase();

  return (
    <div
      role="group"
      aria-label="Color"
      onKeyDown={(e) => moveMenuFocus(e, '[role="menuitemradio"]', 'row')}
      className="flex gap-0.5 pb-1 mb-1"
      style={{ borderBottom: '1px solid var(--pane-focus)' }}
    >
      {shownColors(preferences).map(({ value }) => (
        <button
          key={value}
          type="button"
          role="menuitemradio"
          aria-checked={value === current}
          aria-label={colorLabel(preferences, value)}
          data-tooltip={colorLabel(preferences, value)}
          onClick={() => onPick(value)}
          className={`w-6 h-6 grid place-items-center rounded ${FOCUS_RING_CLASS}`}
        >
          <span
            className="w-3 h-3 rounded-full"
            style={{
              backgroundColor: displayHighlightColor(value),
              boxShadow: value === current ? '0 0 0 2px var(--bg-popup), 0 0 0 3.5px var(--fg-primary)' : undefined,
            }}
          />
        </button>
      ))}
    </div>
  );
};

export default HighlightColorRow;
