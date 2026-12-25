import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface PanelItemProps {
  icon: LucideIcon;
  title: string;
  // One line of context under the title.
  snippet?: string;
  meta?: string;
  // Indent level for items that belong to a heading row, 16px each.
  depth?: number;
  // Unresolved targets: shown dimmed and not clickable.
  disabled?: boolean;
  // Two lines for the title, as names of papers need.
  isTitleLong?: boolean;
  // For an item that switches something on.
  isPressed?: boolean;
  // The item was just added: it drops in.
  enter?: boolean;
  onClick?: () => void;
}

const PanelItem: React.FC<PanelItemProps> = ({ icon: Icon, title, snippet, meta, depth = 0, isTitleLong = false, isPressed, disabled = false, enter = false, onClick }) => (
  <button
    type="button"
    disabled={disabled || !onClick}
    aria-pressed={isPressed}
    onClick={onClick}
    className={`mx-1.5 flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${isPressed ? 'bg-[var(--bg-active)]' : 'enabled:hover:bg-[var(--bg-tertiary)]'} ${enter ? 'motion-row-in' : ''} ${FOCUS_RING_CLASS}`}
    style={{ marginLeft: `calc(0.375rem + ${depth} * 1rem)`, opacity: disabled ? 0.6 : 1 }}
  >
    <Icon size={14} strokeWidth={1.75} className="mt-[3px] shrink-0" style={{ color: 'var(--fg-secondary)' }} />
    <span className="min-w-0 flex-1">
      <span className={`${isTitleLong ? 'line-clamp-2' : 'block truncate'} text-[13px] leading-5`} style={{ color: disabled ? 'var(--fg-secondary)' : 'var(--fg-primary)' }}>
        {title}
      </span>
      {snippet && (
        <span className="line-clamp-1 text-xs leading-[1.4]" style={{ color: 'var(--fg-secondary)' }}>
          {snippet}
        </span>
      )}
      {meta && (
        <span className="block truncate text-[11px] leading-4" style={{ color: 'var(--fg-tertiary)' }}>
          {meta}
        </span>
      )}
    </span>
  </button>
);

export default PanelItem;
