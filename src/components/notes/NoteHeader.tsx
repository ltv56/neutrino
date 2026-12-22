import React, { useCallback, useState } from 'react';
import { BookOpen, CaseSensitive, Check, FileDown, MoreHorizontal, type LucideIcon } from 'lucide-react';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import type { SaveStatus } from '@/lib/noteSaveStatus';

interface NoteHeaderProps {
  status: SaveStatus | null;
  onRetrySave: () => void;
  linkCount: number;
  isLinksOpen: boolean;
  onToggleLinks: () => void;
  readingMode: boolean;
  onToggleReadingMode: () => void;
  showToolbar: boolean;
  onToggleToolbar: () => void;
  onExport: () => void;
}

interface MenuItemProps {
  icon: LucideIcon;
  iconSize?: number;
  label: string;
  // set only for toggles
  checked?: boolean;
  autoFocus?: boolean;
  onClick: () => void;
}

const BUTTON_CLASS = `rounded px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`;

const MenuItem: React.FC<MenuItemProps> = ({ icon: Icon, iconSize = 14, label, checked, autoFocus, onClick }) => (
  <button
    type="button"
    role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
    aria-checked={checked}
    autoFocus={autoFocus}
    onClick={onClick}
    className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 ${FOCUS_RING_CLASS}`}
    style={{ color: 'var(--fg-primary)' }}
  >
    <span className="grid w-4 place-items-center">
      <Icon size={iconSize} strokeWidth={1.75} />
    </span>
    <span className="flex-1 whitespace-nowrap">{label}</span>
    {checked !== undefined && (
      <Check size={12} className="ml-2" style={{ visibility: checked ? 'visible' : 'hidden' }} />
    )}
  </button>
);

const NoteHeader: React.FC<NoteHeaderProps> = ({
  status,
  onRetrySave,
  linkCount,
  isLinksOpen,
  onToggleLinks,
  readingMode,
  onToggleReadingMode,
  showToolbar,
  onToggleToolbar,
  onExport,
}) => {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuAnchor(null), []);

  const choose = (action: () => void) => () => {
    action();
    closeMenu();
  };

  return (
    <div className="flex items-center justify-end gap-1 px-3 py-1.5">
      <div role="status" className="flex min-w-0 items-center gap-1 text-xs mr-1">
        {status?.kind === 'saved' && <span style={{ color: 'var(--fg-tertiary)' }}>Saved</span>}
        {status?.kind === 'failed' && (
          <>
            <span className="whitespace-nowrap" style={{ color: 'var(--danger)' }}>Not saved ·</span>
            <button type="button" onClick={onRetrySave} className={`${BUTTON_CLASS} underline`} style={{ color: 'var(--danger)' }}>
              Retry
            </button>
          </>
        )}
      </div>
      <button
        type="button"
        aria-pressed={isLinksOpen}
        onClick={onToggleLinks}
        className={`${BUTTON_CLASS} ${isLinksOpen ? 'bg-[var(--bg-active)]' : ''}`}
        style={{ color: isLinksOpen ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
      >
        Links {linkCount}
      </button>
      <button
        type="button"
        aria-label="Note options"
        aria-haspopup="menu"
        aria-expanded={menuAnchor !== null}
        onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
        className={BUTTON_CLASS}
        style={{ color: 'var(--fg-secondary)' }}
      >
        <MoreHorizontal size={14} />
      </button>
      {menuAnchor && (
        <AnchoredMenu anchor={menuAnchor} onClose={closeMenu}>
          <MenuItem icon={BookOpen} label="Reading mode" checked={readingMode} autoFocus onClick={choose(onToggleReadingMode)} />
          <MenuItem icon={CaseSensitive} iconSize={18} label="Show toolbar" checked={showToolbar} onClick={choose(onToggleToolbar)} />
          <MenuItem icon={FileDown} label="Export…" onClick={choose(onExport)} />
        </AnchoredMenu>
      )}
    </div>
  );
};

export default NoteHeader;
