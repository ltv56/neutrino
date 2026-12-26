import React from 'react';
import { Eye } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface PeekMenuItemProps {
  /** Anything inside the row to preview. */
  from: Element;
  onPick: () => void;
}

const PeekMenuItem: React.FC<PeekMenuItemProps> = ({ from, onPick }) => (
  <button
    type="button"
    role="menuitem"
    onClick={() => {
      onPick();
      window.dispatchEvent(new CustomEvent('peek:open', { detail: { from } }));
    }}
    className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
    style={{ color: 'var(--fg-primary)' }}
  >
    <Eye size={12} strokeWidth={1.75} />
    <span>Peek</span>
    <span className="ml-auto text-[11px] text-[var(--fg-tertiary)]">Space</span>
  </button>
);

export default PeekMenuItem;
