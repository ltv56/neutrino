import React, { useEffect, useCallback } from 'react';
import { Plus, Columns2 } from 'lucide-react';
import ContentPanel from '@/components/layout/ContentPanel';
import SplitView from '@/components/layout/SplitView';
import { setPendingPulse } from '@/lib/pendingPulse';
import type { Tab } from '@/components/layout/TabBar';
import { createDocumentTab, createNoteTab } from '@/constants/tabs';
import { useSessionsContext } from '@/hooks';
import { noteService, sessionService, readingBehaviorTracker } from '@/services';
import type { WorkspaceState, TabState } from '@/services/tabState';
import { serializeTab } from '@/services/tabRestore';
import { useWorkspaceTabs } from '@/hooks/useWorkspaceTabs';
import { useTabStatePersistence } from '@/hooks/useTabStatePersistence';
import { useSessionContextTracking } from '@/hooks/useSessionContextTracking';
import { useToast } from '@/contexts/ToastContext';
import Tooltip from '@/components/common/Tooltip';
import { PaneContext } from '@/contexts/PaneContext';
import { navHistory } from '@/lib/navHistory';
import { restoreView } from '@/lib/pdfViews';
import { paneShowing, paneWith } from '@/lib/shownPane';

// Shortcuts that move between tabs wait until these are closed
const MODALS = '[aria-modal="true"], .command-palette-content';

interface WorkspacePageProps {
  splitViewOpen: boolean;
  onSplitViewChange: (isOpen: boolean) => void;
}

const WorkspacePage: React.FC<WorkspacePageProps> = ({
  splitViewOpen,
  onSplitViewChange,
}) => {
  const { refetch, selectSession, currentSession } = useSessionsContext();
  const toast = useToast();

  const {
    tabs,
    activeTabId,
    secondaryTabs,
    activeSecondaryTabId,
    focusedPanel,
    focusPane,
    showNewNote,
    revisitTab,
    showNextTab,
    handlePrimaryFocus,
    handleSecondaryFocus,
    handlePrimaryTabChange,
    handleSecondaryTabChange,
    addNewTab,
    closeTab,
    closeSecondaryTab,
    openInSplitView,
    openDocumentTab,
    openNoteTab,
    openSingletonTab,
  } = useWorkspaceTabs(splitViewOpen, onSplitViewChange);

  // Build workspace state with fresh positions
  const getWorkspaceState = React.useCallback((): WorkspaceState => {
    const serialize = (list: Tab[]) => list.map(serializeTab).filter((t): t is TabState => t !== null);
    return {
      tabs: serialize(tabs),
      activeTabId,
      secondaryTabs: serialize(secondaryTabs),
      activeSecondaryTabId,
      splitViewOpen,
      sessionId: currentSession?.id,
    };
  }, [tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen, currentSession]);

  useSessionContextTracking(currentSession);

  const { saveNow } = useTabStatePersistence(getWorkspaceState);

  // Auto-save workspace state when active tab changes or tabs array changes
  useEffect(() => {
    // Debounce to avoid too many saves
    const timer = setTimeout(() => {
      saveNow();
    }, 500); // Save 500ms after change

    return () => clearTimeout(timer);
  }, [activeTabId, tabs.length, saveNow]);

  // Track active document changes for behavior tracking and sync sidebar selection
  useEffect(() => {
    const activeTab =
      splitViewOpen && focusedPanel === 'secondary'
        ? secondaryTabs.find((tab) => tab.id === activeSecondaryTabId)
        : tabs.find((tab) => tab.id === activeTabId);

    const detail = activeTab
      ? { type: activeTab.type, documentId: activeTab.documentId, noteId: activeTab.noteId }
      : null;
    window.__activeWorkspaceTab = detail;
    window.dispatchEvent(new CustomEvent('workspace:active-tab-changed', { detail }));

    if (activeTab?.type === 'document' && activeTab.documentId) {
      readingBehaviorTracker.setActiveDocument(activeTab.documentId);
    } else {
      readingBehaviorTracker.endDocument();
    }
  }, [activeTabId, activeSecondaryTabId, focusedPanel, splitViewOpen, tabs, secondaryTabs]);

  // Back and Forward
  useEffect(() => {
    navHistory.visit('primary', tabs.find((tab) => tab.id === activeTabId));
    navHistory.visit('secondary', splitViewOpen ? secondaryTabs.find((tab) => tab.id === activeSecondaryTabId) : undefined);
  }, [tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen]);

  useEffect(() => {
    const go = (direction: 'back' | 'forward'): void => {
      const place = navHistory[direction]();
      if (!place) return;
      const { pane, tab, view } = place;
      if (view) restoreView(pane, tab.id, view);
      revisitTab(tab, pane);
    };
    const goBack = (): void => go('back');
    const goForward = (): void => go('forward');
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      if (document.querySelector(MODALS)) return;
      e.preventDefault();
      e.stopPropagation();
      go(e.key === 'ArrowLeft' ? 'back' : 'forward');
    };

    window.addEventListener('workspace:go-back', goBack);
    window.addEventListener('workspace:go-forward', goForward);
    // capture: the note editor has its own Alt+arrows
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('workspace:go-back', goBack);
      window.removeEventListener('workspace:go-forward', goForward);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [revisitTab]);

  // Listen for split view requests
  useEffect(() => {
    const handleOpenNoteSplitView = (e: CustomEvent) => {
      const { noteId, title, from } = e.detail;
      // beside the pane that asks, which can be the right one
      if (from === 'secondary') openNoteTab(noteId, title, 'primary');
      else openInSplitView(createNoteTab(noteId, title));
    };

    const handleOpenDocumentSplitView = (e: CustomEvent) => {
      const { documentId, title, page, highlightId } = e.detail;
      const jump = (): void => {
        if (typeof page !== 'number' || page < 1) return;
        window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page, highlightId } }));
      };

      // a PDF already on screen is moved where it is: a second copy would cover the note beside it
      const shown = paneShowing(
        documentId,
        { tabs, activeId: activeTabId },
        splitViewOpen ? { tabs: secondaryTabs, activeId: activeSecondaryTabId } : undefined
      );
      if (shown) {
        focusPane(shown);
        jump();
        return;
      }

      if (highlightId) setPendingPulse(documentId, highlightId);
      openInSplitView(createDocumentTab(documentId, title, page));
      setTimeout(jump, 0);
    };

    window.addEventListener('open-note-split-view', handleOpenNoteSplitView as EventListener);
    window.addEventListener('open-document-split-view', handleOpenDocumentSplitView as EventListener);

    return () => {
      window.removeEventListener('open-note-split-view', handleOpenNoteSplitView as EventListener);
      window.removeEventListener('open-document-split-view', handleOpenDocumentSplitView as EventListener);
    };
  }, [openInSplitView, openNoteTab, focusPane, tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen]);

  // Ctrl+W, Ctrl+Tab and Ctrl+Shift+Tab, in the focused pane
  useEffect(() => {
    const inSecondary = splitViewOpen && focusedPanel === 'secondary' && secondaryTabs.length > 0;
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || !(e.ctrlKey || e.metaKey)) return; // AltGr arrives as Ctrl+Alt
      const closes = e.key.toLowerCase() === 'w' && !e.shiftKey;
      const cycles = e.key === 'Tab' && e.ctrlKey;
      if ((!closes && !cycles) || document.querySelector(MODALS)) return;
      e.preventDefault();
      e.stopPropagation();
      if (closes) {
        if (e.repeat) return; // a held key would close every tab
        if (inSecondary) closeSecondaryTab(activeSecondaryTabId);
        else closeTab(activeTabId);
        return;
      }
      showNextTab(inSecondary ? 'secondary' : 'primary', e.shiftKey ? -1 : 1);
    };
    // capture: the note editor has its own Tab
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activeTabId, secondaryTabs.length, activeSecondaryTabId, splitViewOpen, focusedPanel, closeTab, closeSecondaryTab, showNextTab]);

  const createNewNote = useCallback(async (folderId?: string | null) => {
    try {
      let targetSession = currentSession;

      if (!targetSession) {
        targetSession = await sessionService.getOrCreateQuickNotesSession();
        await refetch();
        selectSession(targetSession);
      }

      const allNotes = await noteService.getAll();
      const sessionNotes = allNotes.filter(n => n.session_id === targetSession.id);
      const untitledPattern = /^Untitled( \d+)?$/;
      const untitledNotes = sessionNotes.filter(n => untitledPattern.test(n.title));

      let newTitle = 'Untitled';
      if (untitledNotes.length > 0) {
        const numbers = untitledNotes
          .map(n => {
            const match = n.title.match(/^Untitled(?: (\d+))?$/);
            return match ? (match[1] ? parseInt(match[1]) : 0) : -1;
          })
          .filter(n => n >= 0);

        const maxNum = Math.max(...numbers);
        newTitle = `Untitled ${maxNum + 1}`;
      }

      const newNote = await noteService.create(
        targetSession.id,
        null,
        folderId || null, // Use passed folderId
        newTitle,
        '',
        'concept'
      );

      showNewNote(createNoteTab(newNote.id, newTitle));

      window.dispatchEvent(new CustomEvent('note-created', {
        detail: { noteId: newNote.id }
      }));
    } catch (err) {
      console.error('Failed to create new note:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (errorMessage.includes('UNIQUE constraint failed') || errorMessage.includes('duplicate')) {
        toast.error('A note with this title already exists in this session');
      } else {
        toast.error(`Failed to create note: ${errorMessage}`);
      }
    }
  }, [currentSession, refetch, selectSession, toast, showNewNote]);

  // Expose handlers via window events
  useEffect(() => {
    const handleOpenDocument = (e: CustomEvent) => {
      const { documentId, title, page, reuse } = e.detail;
      const secondary = splitViewOpen ? { tabs: secondaryTabs, activeId: activeSecondaryTabId } : undefined;
      const open = reuse ? paneWith(documentId, { tabs, activeId: activeTabId }, secondary, focusedPanel) : undefined;
      openDocumentTab(documentId, title, page, open);
    };

    const handleOpenNote = (e: CustomEvent) => {
      const { noteId, title } = e.detail;
      openNoteTab(noteId, title);
    };

    const handleCreateNote = (e: CustomEvent) => {
      const { folderId } = e.detail || {};
      createNewNote(folderId);
    };

    const handleOpenLibrary = () => openSingletonTab('library');
    const handleOpenSessions = () => openSingletonTab('sessions');
    const handleOpenTrash = () => openSingletonTab('trash');
    const handleOpenInbox = () => openSingletonTab('inbox');

    window.addEventListener('workspace:open-document', handleOpenDocument as EventListener);
    window.addEventListener('workspace:open-note', handleOpenNote as EventListener);
    window.addEventListener('workspace:create-note', handleCreateNote as EventListener);
    window.addEventListener('workspace:open-library', handleOpenLibrary);
    window.addEventListener('workspace:open-sessions', handleOpenSessions);
    window.addEventListener('workspace:open-trash', handleOpenTrash);
    window.addEventListener('workspace:open-inbox', handleOpenInbox);

    return () => {
      window.removeEventListener('workspace:open-document', handleOpenDocument as EventListener);
      window.removeEventListener('workspace:open-note', handleOpenNote as EventListener);
      window.removeEventListener('workspace:create-note', handleCreateNote as EventListener);
      window.removeEventListener('workspace:open-library', handleOpenLibrary);
      window.removeEventListener('workspace:open-sessions', handleOpenSessions);
      window.removeEventListener('workspace:open-trash', handleOpenTrash);
      window.removeEventListener('workspace:open-inbox', handleOpenInbox);
    };
  }, [openDocumentTab, openNoteTab, createNewNote, openSingletonTab, tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen, focusedPanel]);

  // Expose manual save for debugging
  useEffect(() => {
    window.__debugSaveTabState = saveNow;
  }, [saveNow]);

  const showSplit = splitViewOpen && secondaryTabs.length > 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col" style={{ position: 'relative', minWidth: 0, overflow: 'hidden' }}>
      <div className="flex-1 min-h-0 relative">
        {/* Fixed Toolbar (like VS Code - top right of tabbar area) */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            height: 'var(--tabbar-height, 32px)',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            paddingRight: '8px',
            zIndex: 10,
            pointerEvents: 'none', // Allow clicks to pass through to tabs
          }}
        >
          {/* Split View button */}
          <Tooltip content="Open in Split View" placement='bottom-right'>
            <button
              onClick={() => {
                const activeTab = tabs.find(t => t.id === activeTabId);
                if (activeTab) openInSplitView(activeTab);
              }}
              className="p-0.5 rounded hover:bg-[var(--bg-active)] transition-colors"
              aria-label="Open in split view"
              style={{ pointerEvents: 'auto' }}
            >
              <Columns2 size={18} style={{ color: 'var(--fg-secondary)' }} />
            </button>
          </Tooltip>

          {/* Add tab button */}
          <Tooltip content="New Tab" placement='bottom-right'>
            <button
              onClick={addNewTab}
              className="p-0.5 rounded hover:bg-[var(--bg-active)] transition-colors"
              aria-label="Add new tab"
              style={{ pointerEvents: 'auto' }}
            >
              <Plus size={18} style={{ color: 'var(--fg-secondary)' }} />
            </button>
          </Tooltip>
        </div>

        {/* One tree whether split or not, so the left pane is never remounted (a PDF would reload) */}
        <SplitView
          primaryContent={
            <ContentPanel
              tabs={tabs}
              activeTabId={activeTabId}
              onTabChange={handlePrimaryTabChange}
              onTabClose={closeTab}
              isRightmost={!showSplit}
              isFocused={showSplit && focusedPanel === 'primary'}
              onFocus={showSplit ? handlePrimaryFocus : undefined}
            />
          }
          secondaryContent={
            showSplit ? (
              <PaneContext.Provider value="secondary">
                <ContentPanel
                  tabs={secondaryTabs}
                  activeTabId={activeSecondaryTabId}
                  onTabChange={handleSecondaryTabChange}
                  onTabClose={closeSecondaryTab}
                  showCloseOnSingleTab={true}
                  isRightmost={true}
                  isFocused={focusedPanel === 'secondary'}
                  onFocus={handleSecondaryFocus}
                />
              </PaneContext.Provider>
            ) : null
          }
        />
      </div>
    </div>
  );
};

export default WorkspacePage;
