import React, { lazy, Suspense, useLayoutEffect, useRef } from 'react';
import type { Tab } from './TabBar';
import SessionsPage from '@/pages/SessionsPage';
import LibraryTab from '@/components/library/LibraryTab';
import TrashTab from '@/components/trash/TrashTab';
import InboxTab from '@/components/inbox/InboxTab';
import { NoteEditor } from '@/components/notes/NoteEditor';
import { useSessionsContext } from '@/hooks';
import './TabBar.css';
import { log } from '../../lib/logger';

// Lazy load PDF viewer - only loads when needed
const PDFViewer = lazy(() => import('@/components/pdf/PDFViewer'));

interface MainContentProps {
  activeTab?: Tab;
  isFocused?: boolean;
  isDimmed?: boolean;
}

const MainContent: React.FC<MainContentProps> = ({ activeTab, isFocused = true, isDimmed = false }) => {
  const { currentSession } = useSessionsContext();

  // Animated in place: a keyed wrapper would remount the note editor on every switch
  const contentRef = useRef<HTMLDivElement>(null);
  const shownTabRef = useRef(activeTab?.id);
  useLayoutEffect(() => {
    if (shownTabRef.current === activeTab?.id) return;
    shownTabRef.current = activeTab?.id;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    contentRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' });
  }, [activeTab?.id]);

  const renderTabContent = () => {
    if (!activeTab) return null;

    if (activeTab.type === 'document' && activeTab.documentId) {
      return (
        <Suspense fallback={
          <div className="flex items-center justify-center h-full">
            <div className="text-secondary loading-late">Loading PDF viewer...</div>
          </div>
        }>
          <PDFViewer
            key={activeTab.documentId}
            documentId={activeTab.documentId}
            tabId={activeTab.id}
            openAt={activeTab.openAt}
            initialScrollPosition={activeTab.scrollPosition}
            // a single pane passes isFocused=false only for styling; keys must still work there
            isFocused={!isDimmed}
          />
        </Suspense>
      );
    }

    if (activeTab.type === 'note') {
      return (
        <NoteEditor
          noteId={activeTab.noteId}
          isFocused={!isDimmed}
          sessionId={currentSession?.id}
          onSave={(noteId) => {
            log.debug('Note saved:', noteId);
          }}
        />
      );
    }

    if (activeTab.type === 'library') return <LibraryTab />;
    if (activeTab.type === 'sessions') return <SessionsPage />;
    if (activeTab.type === 'trash') return <TrashTab />;
    if (activeTab.type === 'inbox') return <InboxTab isFocused={!isDimmed} />;

    return activeTab.content;
  };

  return (
    <div
      className="h-full flex flex-col overflow-hidden main-content-with-corner-borders"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderRadius: '8px',
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: isFocused ? 'var(--pane-focus)' : 'var(--border-light)',
        opacity: isDimmed ? 0.92 : 1,
        transition: 'border-color 150ms ease-out, opacity 150ms ease-out',
      }}
    >
      <div ref={contentRef} className="flex-1 min-h-0">
        {renderTabContent()}
      </div>
    </div>
  );
};

export default MainContent;
