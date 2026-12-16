import React, { lazy, Suspense } from 'react';
import type { Tab } from './TabBar';
import SessionsPage from '@/pages/SessionsPage';
import LibraryTab from '@/components/library/LibraryTab';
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
          sessionId={currentSession?.id}
          onSave={(noteId) => {
            log.debug('Note saved:', noteId);
          }}
        />
      );
    }

    if (activeTab.type === 'library') return <LibraryTab />;
    if (activeTab.type === 'sessions') return <SessionsPage />;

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
      <div className="flex-1 min-h-0">
        {renderTabContent()}
      </div>
    </div>
  );
};

export default MainContent;
