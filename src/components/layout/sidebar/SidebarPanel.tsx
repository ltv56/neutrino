import React, { useEffect, useState } from 'react';
import { SIDEBAR_FILTER_THRESHOLD } from '@/constants/sidebar';
import { NotesList } from '@/components/notes/NotesList';
import SessionDocumentsList from '@/components/sessions/SessionDocumentsList';
import SidebarFilter from './SidebarFilter';
import { useSessionsContext } from '@/hooks';

interface SidebarPanelProps {
  onNoteSelect?: (noteId: string, title: string) => void;
  onDocumentSelect?: (documentId: string, title: string) => void;
}

const SidebarPanel: React.FC<SidebarPanelProps> = ({ onNoteSelect, onDocumentSelect }) => {
  const { currentSession } = useSessionsContext();
  const [query, setQuery] = useState('');
  const [paperTotal, setPaperTotal] = useState(0);
  const [noteTotal, setNoteTotal] = useState(0);
  const [isDropOver, setIsDropOver] = useState(false);

  const total = paperTotal + noteTotal;
  const showFilter = total > SIDEBAR_FILTER_THRESHOLD;

  // The Library panel reports whether the dragged document is over the scroller.
  useEffect(() => {
    const over = () => setIsDropOver(true);
    const leave = () => setIsDropOver(false);
    window.addEventListener('session:drag-over', over);
    window.addEventListener('session:drag-leave', leave);
    return () => {
      window.removeEventListener('session:drag-over', over);
      window.removeEventListener('session:drag-leave', leave);
    };
  }, []);

  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0">
      <div
        className="shrink-0 truncate text-sm font-semibold"
        style={{ color: 'var(--fg-primary)', padding: '10px 14px 6px' }}
        title={currentSession?.title}
      >
        {currentSession?.title ?? 'No session'}
      </div>

      {showFilter && (
        <SidebarFilter value={query} onChange={setQuery} placeholder={`Filter ${total} items…`}
          ariaLabel="Filter sidebar"
        />
      )}

      <div data-drop-target="session" className="relative flex flex-col flex-1 min-h-0">
        <div className="custom-scrollbar flex-1 overflow-y-auto min-h-0">
          {/* Stale query is ignored once the filter box is gone. */}
          <SessionDocumentsList
            query={showFilter ? query : ''}
            onDocumentSelect={onDocumentSelect}
            onTotalChange={setPaperTotal}
          />
          <NotesList
            sessionId={currentSession?.id}
            query={showFilter ? query : ''}
            onNoteSelect={onNoteSelect}
            onTotalChange={setNoteTotal}
          />
        </div>
        {/* Drawn above the sticky group headers so they don't cut the outline */}
        {isDropOver && (
          <div
            className="pointer-events-none absolute inset-1 z-20 rounded-md"
            style={{
              border: '1.5px dashed var(--fg-secondary)',
              backgroundColor: 'color-mix(in srgb, var(--fg-secondary) 10%, transparent)',
            }}
          />
        )}
      </div>
    </div>
  );
};

export default SidebarPanel;
