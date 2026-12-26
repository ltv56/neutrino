import React, { useEffect, useState } from 'react';
import Tooltip from '@/components/common/Tooltip';
import { currentTarget } from '@/lib/noteTargets';
import { ChevronRight, MessageSquarePlus, Quote } from 'lucide-react';
import { displayHighlightColor, type HighlightColor } from '@/constants/highlight';
import { useHighlightColors } from '@/hooks/useHighlightColors';
import { colorLabel, defaultHighlightColor, setHighlightColors, shownColors } from '@/lib/highlightColors';
import { isEditableEventTarget, OVERLAYS } from '@/lib/pdfShortcuts';
import { placeSelectionToolbar } from '@/lib/selectionToolbarPosition';
import { useExitFade } from '@/lib/useExitFade';

interface SelectionToolbarProps {
  position: { x: number; top: number; bottom: number };
  pageWidth: number;
  onHighlight: (color: string) => void;
  onComment: () => void;
  onQuoteToNote?: (choose: boolean) => void;
  /** The side panel of this PDF, whose note a quote goes to first. */
  panelId: string;
}

const quoteHint = (panelId: string): string => {
  const note = currentTarget(panelId);
  return note ? `Quote to “${note.title()}” · Shift: choose` : 'Quote to Note';
};

const CANVAS_OFFSET = 16;
const BUTTON = 28;
const DOT_BUTTON = 24;
const GAP = 2;
const PADDING = 3;
const BORDER = 1;
const DIVIDER = 7;
const TOOLBAR_HEIGHT = 36;

const buttonStyle: React.CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  width: BUTTON,
  height: BUTTON,
  border: 'none',
  borderRadius: '50%',
  background: 'transparent',
  color: 'var(--fg-secondary)',
  cursor: 'pointer',
};

const dotButtonStyle: React.CSSProperties = { ...buttonStyle, width: DOT_BUTTON };

const hover = (on: boolean) => (e: React.MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.style.background = on ? 'var(--bg-active)' : 'transparent';
};

/** Small pill shown above the selected text: a color to highlight with, Comment, or Quote to Note. */
const SelectionToolbar: React.FC<SelectionToolbarProps> = ({
  position,
  pageWidth,
  onHighlight,
  onComment,
  onQuoteToNote,
  panelId,
}) => {
  const exitRef = useExitFade<HTMLDivElement>();
  const preferences = useHighlightColors();
  const [isExpanded, setIsExpanded] = useState(false);
  const shown = shownColors(preferences);
  const isFolded = preferences.picker === 'last' && shown.length > 1 && !isExpanded;
  const onBar = isFolded ? shown.filter((color) => color.value === defaultHighlightColor()) : shown;

  const mark = (color: string): void => {
    setHighlightColors({ last: color });
    onHighlight(color);
  };

  const nameOf = ({ value, name, hint }: HighlightColor): string => {
    const label = colorLabel(preferences, value);
    return label === name ? `${name}, e.g. ${hint.toLowerCase()}` : label;
  };

  // 1 to 8 mark with the color at that place, also while the bar shows only the last one
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const color = shown[Number(e.key) - 1];
      if (!color || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      if (isEditableEventTarget(e.target as HTMLElement | null) || window.document.querySelector(OVERLAYS)) return;
      e.preventDefault();
      mark(color.value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const others = onQuoteToNote ? 2 : 1;
  const width =
    onBar.length * (DOT_BUTTON + GAP) + (isFolded ? DOT_BUTTON + GAP : 0) + DIVIDER + others * (GAP + BUTTON) + 2 * (PADDING + BORDER);
  const { left, top } = placeSelectionToolbar({
    x: position.x,
    top: position.top,
    bottom: position.bottom,
    pageWidth,
    toolbarWidth: width,
    toolbarHeight: TOOLBAR_HEIGHT,
    canvasOffset: CANVAS_OFFSET,
  });

  return (
    <div
      ref={exitRef}
      role="toolbar"
      aria-label="Selection actions"
      className="motion-popover origin-bottom"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'absolute',
        left: `${left}px`,
        top: `${top}px`,
        zIndex: 999,
        display: 'flex',
        alignItems: 'center',
        gap: GAP,
        padding: PADDING,
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border)',
        borderRadius: 999,
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
      }}
    >
      {onBar.map((color) => (
        <Tooltip key={color.value} content={`${nameOf(color)} · ${shown.indexOf(color) + 1}`}>
          <button
            type="button"
            onClick={() => mark(color.value)}
            aria-label={`Highlight: ${colorLabel(preferences, color.value)}`}
            style={dotButtonStyle}
            onMouseEnter={hover(true)}
            onMouseLeave={hover(false)}
          >
            <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: displayHighlightColor(color.value) }} />
          </button>
        </Tooltip>
      ))}
      {isFolded && (
        <Tooltip content="More colors">
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            aria-label="More colors"
            style={dotButtonStyle}
            onMouseEnter={hover(true)}
            onMouseLeave={hover(false)}
          >
            <ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
      )}
      <span aria-hidden className="w-px h-4 mx-[3px] shrink-0" style={{ backgroundColor: 'var(--border)' }} />
      <Tooltip content="Comment">
        <button
          type="button"
          onClick={onComment}
          aria-label="Comment"
          style={buttonStyle}
          onMouseEnter={hover(true)}
          onMouseLeave={hover(false)}
        >
          <MessageSquarePlus size={15} strokeWidth={1.75} />
        </button>
      </Tooltip>
      {onQuoteToNote && (
        <Tooltip content={quoteHint(panelId)}>
        <button
          type="button"
          onClick={(e) => onQuoteToNote(e.shiftKey)}
          aria-label="Quote to Note"
          style={buttonStyle}
          onMouseEnter={hover(true)}
          onMouseLeave={hover(false)}
        >
          <Quote size={15} strokeWidth={1.75} />
        </button>
        </Tooltip>
      )}
    </div>
  );
};

export default SelectionToolbar;
