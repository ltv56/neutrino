import React from 'react';
import { Highlighter, MessageSquarePlus } from 'lucide-react';

interface SelectionToolbarProps {
  position: { x: number; y: number };
  onHighlight: () => void;
  onComment: () => void;
}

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

/** Small icon pill shown under the selected text: Highlight (filled) or Comment (note only). */
const SelectionToolbar: React.FC<SelectionToolbarProps> = ({ position, onHighlight, onComment }) => (
  <div
    role="toolbar"
    aria-label="Selection actions"
    onMouseDown={(e) => e.preventDefault()}
    style={{
      position: 'absolute',
      left: `${position.x}px`,
      top: `${position.y + 6}px`,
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
      <Highlighter size={15} />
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
      <MessageSquarePlus size={15} />
    </button>
  </div>
);

export default SelectionToolbar;
