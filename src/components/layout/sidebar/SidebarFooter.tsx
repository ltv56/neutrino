import React, { useCallback, useEffect, useState } from 'react';
import { Inbox, LibraryBig, Trash, type LucideIcon } from 'lucide-react';
import { documentService } from '@/services';
import { useInboxItems } from '@/components/inbox/useInboxItems';
import { useTrashItems } from '@/components/trash/useTrashItems';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

interface FooterRowProps {
  icon: LucideIcon;
  label: string;
  count: number | null;
  onOpen: () => void;
}

const FooterRow: React.FC<FooterRowProps> = ({ icon: Icon, label, count, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className={`flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-[13px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] ${FOCUS_RING_CLASS}`}
  >
    <Icon size={14} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--fg-tertiary)' }} />
    <span className="flex-1 text-left">{label}</span>
    {count !== null && (
      <span className="text-[11px] tabular-nums" style={{ color: 'var(--fg-tertiary)' }}>
        {count}
      </span>
    )}
  </button>
);

interface SidebarFooterProps {
  onOpenInbox: () => void;
  onOpenLibrary: () => void;
  onOpenTrash: () => void;
}

const SidebarFooter: React.FC<SidebarFooterProps> = ({ onOpenInbox, onOpenLibrary, onOpenTrash }) => {
  const unsorted = useInboxItems().items?.length ?? 0;
  const trashed = useTrashItems().items?.length ?? 0;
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
      className="shrink-0 flex flex-col px-1.5 py-1.5"
      style={{ borderTop: '1px solid var(--border-light)' }}
    >
      <FooterRow icon={Inbox} label="Inbox" count={unsorted || null} onOpen={onOpenInbox} />
      <FooterRow icon={LibraryBig} label="Library" count={count} onOpen={onOpenLibrary} />
      <FooterRow icon={Trash} label="Trash" count={trashed || null} onOpen={onOpenTrash} />
    </div>
  );
};

export default SidebarFooter;
