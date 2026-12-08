import React from 'react';
import { Highlighter, MessageSquarePlus } from 'lucide-react';
import { placeSelectionToolbar } from '@/lib/selectionToolbarPosition';

interface SelectionToolbarProps {
  position: { x: number; top: number; bottom: number };
  pageWidth: number;
  onHighlight: () => void;
  onComment: () => void;
}

const CANVAS_OFFSET = 16;
const TOOLBAR_WIDTH = 66;
const TOOLBAR_HEIGHT = 36;

const buttonStyle: React.CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  width: 28,
  height: 28,
  border: 'none',
  borderRadius: '50%',
  background: 'transparent',
  color: 'var(--fg-secondary)',
  cursor: 'pointer',
};

const hover = (on: boolean) => (e: React.MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.style.background = on ? 'var(--bg-active)' : 'transparent';
};

/** Small icon pill shown above the selected text: Highlight (filled) or Comment (note only). */
const SelectionToolbar: React.FC<SelectionToolbarProps> = ({ position, pageWidth, onHighlight, onComment }) => {
  const { left, top } = placeSelectionToolbar({
    x: position.x,
    top: position.top,
    bottom: position.bottom,
    pageWidth,
    toolbarWidth: TOOLBAR_WIDTH,
    toolbarHeight: TOOLBAR_HEIGHT,
    canvasOffset: CANVAS_OFFSET,
  });

  return (
    <div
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
        gap: 2,
        padding: 3,
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border)',
        borderRadius: 999,
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
      }}
    >
      <button
        type="button"
        onClick={onHighlight}
        title="Highlight"
        aria-label="Highlight"
        style={buttonStyle}
        onMouseEnter={hover(true)}
        onMouseLeave={hover(false)}
      >
        <Highlighter size={15} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        onClick={onComment}
        title="Comment"
        aria-label="Comment"
        style={buttonStyle}
        onMouseEnter={hover(true)}
        onMouseLeave={hover(false)}
      >
        <MessageSquarePlus size={15} strokeWidth={1.75} />
      </button>
    </div>
  );
};

export default SelectionToolbar;
