import React, { useCallback, useState } from 'react';
import { BookOpen, CaseSensitive, Check, MoreHorizontal, type LucideIcon } from 'lucide-react';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface NoteHeaderProps {
  linkCount: number;
  isLinksOpen: boolean;
  onToggleLinks: () => void;
  readingMode: boolean;
  onToggleReadingMode: () => void;
  showToolbar: boolean;
  onToggleToolbar: () => void;
}

interface MenuToggleProps {
  icon: LucideIcon;
  iconSize?: number;
  label: string;
  checked: boolean;
  autoFocus?: boolean;
  onClick: () => void;
}

const BUTTON_CLASS = `rounded px-2 py-1 text-xs hover:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`;

const MenuToggle: React.FC<MenuToggleProps> = ({ icon: Icon, iconSize = 14, label, checked, autoFocus, onClick }) => (
  <button
    type="button"
    role="menuitemcheckbox"
    aria-checked={checked}
    autoFocus={autoFocus}
    onClick={onClick}
    className={`w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)] flex items-center gap-2 ${FOCUS_RING_CLASS}`}
    style={{ color: 'var(--fg-primary)' }}
  >
    <span className="grid w-4 place-items-center">
      <Icon size={iconSize} strokeWidth={1.75} />
    </span>
    <span className="flex-1 whitespace-nowrap">{label}</span>
    <Check size={12} className="ml-2" style={{ visibility: checked ? 'visible' : 'hidden' }} />
  </button>
);

const NoteHeader: React.FC<NoteHeaderProps> = ({
  linkCount,
  isLinksOpen,
  onToggleLinks,
  readingMode,
  onToggleReadingMode,
  showToolbar,
  onToggleToolbar,
}) => {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuAnchor(null), []);

  const choose = (action: () => void) => () => {
    action();
    closeMenu();
  };

  return (
    <div className="flex items-center justify-end gap-1 px-3 py-1.5">
      <span className="text-xs mr-1" style={{ color: 'var(--fg-tertiary)' }}>
        Auto-saved
      </span>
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
          <MenuToggle icon={BookOpen} label="Reading mode" checked={readingMode} autoFocus onClick={choose(onToggleReadingMode)} />
          <MenuToggle icon={CaseSensitive} iconSize={18} label="Show toolbar" checked={showToolbar} onClick={choose(onToggleToolbar)} />
        </AnchoredMenu>
      )}
    </div>
  );
};

export default NoteHeader;
