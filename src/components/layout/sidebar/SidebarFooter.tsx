import React, { useCallback, useEffect, useState } from 'react';
import { LibraryBig, Settings } from 'lucide-react';
import { documentService } from '@/services';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import ThemeToggle from '../titlebar/ThemeToggle';
import Tooltip from '@/components/common/Tooltip';

const SETTINGS_BUTTON_CLASS = `flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`;

interface SidebarFooterProps {
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const SidebarFooter: React.FC<SidebarFooterProps> = ({
  onOpenLibrary,
  onOpenSettings,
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

  return (
    <div
      className="shrink-0 flex items-center gap-1 px-1.5 py-1.5"
      style={{ borderTop: '1px solid var(--border-light)' }}
    >
      <button
        type="button"
        onClick={onOpenLibrary}
        className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
      >
        <LibraryBig size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="flex-1 text-left">Library</span>
        {count !== null && (
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {count}
          </span>
        )}
      </button>

      <div className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border)' }} />

      <ThemeToggle isDarkMode={isDarkMode} onToggleTheme={onToggleTheme} />
      <Tooltip content="Settings" placement="top">
        <button type="button" aria-label="Settings" onClick={onOpenSettings} className={SETTINGS_BUTTON_CLASS}>
          <Settings size={16} strokeWidth={1.75} />
        </button>
      </Tooltip>
    </div>
  );
};

export default SidebarFooter;
