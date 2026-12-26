import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SidebarRowProps {
  icon?: LucideIcon;
  title: string;
  selected?: boolean;
  // Set on rows that toggle a group open or closed.
  expanded?: boolean;
  // Indent levels, 16px each.
  depth?: number;
  // Muted trailing text or icon; swapped for the actions on hover or focus.
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  onClick: () => void;
  onMouseDown?: (e: React.MouseEvent) => void;
  style?: React.CSSProperties;
  // What Space previews, e.g. "document:<id>". Without it Space opens the row, like Enter.
  peek?: string;
  // The row was just added: it drops in.
  enter?: boolean;
}

interface SidebarRowActionProps {
  label: string;
  onClick: (e: React.MouseEvent) => void;
  danger?: boolean;
  // Trigger of a menu: announces the popup and its open state.
  menuOpen?: boolean;
  children: React.ReactNode;
}

export const SidebarRowAction: React.FC<SidebarRowActionProps> = ({ label, onClick, danger, menuOpen, children }) => (
  <button
    type="button"
    data-tooltip={label}
    aria-label={label}
    aria-haspopup={menuOpen === undefined ? undefined : 'menu'}
    aria-expanded={menuOpen}
    // The row starts a drag on mousedown.
    onMouseDown={(e) => e.stopPropagation()}
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    className={`flex h-5 w-5 items-center justify-center rounded text-[var(--fg-tertiary)] transition-colors hover:bg-[color-mix(in_srgb,var(--fg-primary)_10%,transparent)] ${
      danger ? 'hover:text-[var(--danger)]' : 'hover:text-[var(--fg-primary)]'
    } ${FOCUS_RING_CLASS}`}
  >
    {children}
  </button>
);

const SidebarRow: React.FC<SidebarRowProps> = ({
  icon: Icon,
  title,
  selected = false,
  expanded,
  depth = 0,
  meta,
  actions,
  onClick,
  onMouseDown,
  style,
  peek,
  enter = false,
}) => (
  <div
    role="button"
    tabIndex={0}
    data-sidebar-row="true"
    data-peek={peek}
    aria-current={selected ? 'true' : undefined}
    aria-expanded={expanded}
    onClick={onClick}
    onMouseDown={onMouseDown}
    onKeyDown={(e) => {
      // Keys from the nested action buttons must not open the row.
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || (e.key === ' ' && !peek)) {
        e.preventDefault();
        onClick();
      }
    }}
    className={`group mx-1.5 flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] transition-colors ${
      selected
        ? 'bg-[var(--bg-active)] text-[var(--fg-primary)] font-medium'
        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] data-peeking:bg-[var(--bg-active)] data-peeking:text-[var(--fg-primary)]'
    } ${enter ? 'motion-row-in' : ''} ${FOCUS_RING_CLASS}`}
    style={{ paddingLeft: 8 + depth * 16, ...style }}
  >
    {Icon && (
      <Icon
        size={14}
        strokeWidth={1.65}
        className="shrink-0"
        style={{ color: selected ? 'var(--accent-glyph)' : 'var(--fg-tertiary)' }}
      />
    )}
    <span data-tooltip={title} data-tooltip-truncated data-tooltip-placement="right" className="min-w-0 flex-1 truncate">
      {title}
    </span>
    <span className="grid h-5 min-w-8 shrink-0 items-center justify-items-end">
      <span className="pointer-events-none col-start-1 row-start-1 text-[11px] tabular-nums text-[var(--fg-tertiary)] transition-opacity duration-100 group-hover:opacity-0 group-focus-within:opacity-0">
        {meta}
      </span>
      <span className="col-start-1 row-start-1 flex items-center gap-0.5 opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100">
        {actions}
      </span>
    </span>
  </div>
);

export default SidebarRow;
