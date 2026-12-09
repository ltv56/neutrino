import React, { useCallback, useEffect, useState } from 'react';
import { LibraryBig } from 'lucide-react';
import { documentService } from '@/services';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface SidebarFooterProps {
  onOpenLibrary: () => void;
}

const SidebarFooter: React.FC<SidebarFooterProps> = ({ onOpenLibrary }) => {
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
      className="shrink-0 flex items-center px-1.5 py-1.5"
      style={{ borderTop: '1px solid var(--border-light)' }}
    >
      <button
        type="button"
        onClick={onOpenLibrary}
        className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
      >
        <LibraryBig size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
        <span className="flex-1 text-left">Library</span>
        {count !== null && (
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
            {count}
          </span>
        )}
      </button>
    </div>
  );
};

export default SidebarFooter;
