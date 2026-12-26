import React from 'react';
import { Eye } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface PeekMenuItemProps {
  /** Anything inside the row to preview. */
  from: Element;
  onPick: () => void;
  /** The larger menus of the Library. */
  isLarge?: boolean;
}

const PeekMenuItem: React.FC<PeekMenuItemProps> = ({ from, onPick, isLarge = false }) => (
  <button
    type="button"
    role="menuitem"
    onClick={() => {
      onPick();
      window.dispatchEvent(new CustomEvent('peek:open', { detail: { from } }));
    }}
    className={`w-full py-1.5 text-left flex items-center whitespace-nowrap ${isLarge ? 'px-2.5 rounded-md text-[13px] gap-2.5' : 'px-3 text-xs gap-2'} ${FOCUS_RING_CLASS}`}
    style={{ color: 'var(--fg-primary)' }}
  >
    <Eye size={isLarge ? 14 : 12} strokeWidth={1.75} style={isLarge ? { color: 'var(--fg-secondary)' } : undefined} />
    <span>Peek</span>
    <span className="ml-auto text-[11px] text-[var(--fg-tertiary)]">Space</span>
  </button>
);

export default PeekMenuItem;
