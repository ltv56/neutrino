import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, LibraryBig, Settings } from 'lucide-react';
import { documentService } from '@/services';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import ThemeToggle from '../titlebar/ThemeToggle';
import Tooltip from '@/components/common/Tooltip';

// No handler yet: looks inert, still focusable for the tooltip.
const SETTINGS_BUTTON_CLASS = `flex h-7 w-7 shrink-0 cursor-default items-center justify-center rounded-md text-[var(--fg-tertiary)] ${FOCUS_RING_CLASS}`;

interface SidebarFooterProps {
  isLibraryOpen: boolean;
  onToggleLibrary: () => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const SidebarFooter: React.FC<SidebarFooterProps> = ({
  isLibraryOpen,
  onToggleLibrary,
  isDarkMode,
  onToggleTheme,
}) => {
  const [count, setCount] = useState<number | null>(null);

  const loadCount = useCallback(async () => {
    try {
      setCount((await documentService.getAll()).length);
    } catch (error) {
      console.error('Failed to count library documents:', error);
    }
  }, []);

  useEffect(() => {
    loadCount();
    window.addEventListener('vault:reload-documents', loadCount);
    return () => window.removeEventListener('vault:reload-documents', loadCount);
  }, [loadCount]);

  const Chevron = isLibraryOpen ? ChevronDown : ChevronUp;

  return (
    <div
      className="shrink-0 flex items-center gap-1 px-1.5 py-1.5"
      style={{ borderTop: '1px solid var(--border-light)' }}
    >
      <button
        type="button"
        onClick={onToggleLibrary}
        aria-expanded={isLibraryOpen}
        className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${
          isLibraryOpen ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
        } ${FOCUS_RING_CLASS}`}
      >
        <LibraryBig size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="flex-1 text-left">Library</span>
        {count !== null && (
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {count}
          </span>
        )}
        <Chevron size={14} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
      </button>

      <div className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border)' }} />

      <ThemeToggle isDarkMode={isDarkMode} onToggleTheme={onToggleTheme} />
      <Tooltip content="Settings (coming soon)" placement="top">
        <button type="button" aria-label="Settings" aria-disabled="true" className={SETTINGS_BUTTON_CLASS}>
          <Settings size={16} strokeWidth={1.75} />
        </button>
      </Tooltip>
    </div>
  );
};

export default SidebarFooter;
