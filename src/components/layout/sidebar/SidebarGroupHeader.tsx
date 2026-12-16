import React from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SidebarGroupHeaderProps {
  title: string;
  count: number;
  collapsed?: boolean;
  // Must match the surface the header sticks on.
  background?: string;
  // Omit for a header that cannot collapse.
  onToggle?: () => void;
  children?: React.ReactNode;
}

interface HeaderActionProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  // Trigger of a menu: announces the popup and its open state.
  menuOpen?: boolean;
}

export const HeaderAction: React.FC<HeaderActionProps> = ({ icon: Icon, label, onClick, menuOpen }) => (
  <Tooltip content={label} placement="bottom">
    <button
      type="button"
      aria-label={label}
      aria-haspopup={menuOpen === undefined ? undefined : 'menu'}
      aria-expanded={menuOpen}
      onClick={onClick}
      className={`flex h-[22px] w-[22px] items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
    >
      <Icon size={14} />
    </button>
  </Tooltip>
);

const LABEL_CLASS = 'flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em]';

const SidebarGroupHeader: React.FC<SidebarGroupHeaderProps> = ({
  title,
  count,
  collapsed = false,
  background = 'var(--bg-secondary)',
  onToggle,
  children,
}) => {
  const label = (
    <>
      {onToggle && (
        <ChevronRight size={12} className={`shrink-0 transition-transform duration-[220ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${collapsed ? '' : 'rotate-90'}`} />
      )}
      <span className="truncate">{title}</span>
      <span className="tabular-nums">{count}</span>
    </>
  );

  return (
    // Sticky so rows scroll under it; the card colour hides them.
    <div
      className="group sticky top-0 z-[5] flex h-7 items-center pr-1.5"
      style={{ backgroundColor: background, color: 'var(--fg-tertiary)' }}
    >
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className={`${LABEL_CLASS} h-full pl-3.5 transition-colors hover:text-[var(--fg-secondary)] ${FOCUS_RING_CLASS}`}
        >
          {label}
        </button>
      ) : (
        <div className={`${LABEL_CLASS} pl-3.5`}>{label}</div>
      )}
      <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-within:opacity-100">
        {children}
      </div>
    </div>
  );
};

export default SidebarGroupHeader;
