import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Plus, Columns2 } from 'lucide-react';
import ContentPanel from '@/components/layout/ContentPanel';
import SplitView from '@/components/layout/SplitView';
import { setPendingPulse } from '@/lib/pendingPulse';
import type { Tab } from '@/components/layout/TabBar';
import { createEmptyTab, createDocumentTab, createNoteTab, requestPage } from '@/constants/tabs';
import { useSessionsContext } from '@/hooks';
import { noteService, sessionService, readingBehaviorTracker } from '@/services';
import { tabStateService, type WorkspaceState, type TabState } from '@/services/tabState';
import { serializeTab, restoreTabs } from '@/services/tabRestore';
import { tabPositionTracker } from '@/services/tabPositionTracker';
import { useTabStatePersistence } from '@/hooks/useTabStatePersistence';
import { useSessionContextTracking } from '@/hooks/useSessionContextTracking';
import { useToast } from '@/contexts/ToastContext';
import Tooltip from '@/components/common/Tooltip';
import { PaneContext } from '@/contexts/PaneContext';
import { navHistory } from '@/lib/navHistory';
import { restoreView } from '@/lib/pdfViews';
import { paneShowing, paneWith } from '@/lib/shownPane';
import { cycleTab, tabAfterClose } from '@/lib/tabNavigation';

const SINGLETON_TITLES = { inbox: 'Inbox', library: 'Library', sessions: 'Sessions', trash: 'Trash' } as const;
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

  // Tab management
  const [initialTab] = useState(() => createEmptyTab());
  const [tabs, setTabs] = useState<Tab[]>([initialTab]);
  const [activeTabId, setActiveTabId] = useState(initialTab.id);

  // Split view state
  const [secondaryTabs, setSecondaryTabs] = useState<Tab[]>([]);
  const [activeSecondaryTabId, setActiveSecondaryTabId] = useState<string>('');
  const [focusedPanel, setFocusedPanel] = useState<'primary' | 'secondary'>('primary');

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


  // Track focused panel
  const handlePrimaryFocus = useCallback(() => {
    setFocusedPanel('primary');
  }, []);

  const handleSecondaryFocus = useCallback(() => {
    setFocusedPanel('secondary');
  }, []);

  // Wrapper to track focused panel when changing tabs
  const handlePrimaryTabChange = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    setFocusedPanel('primary');
  }, []);

  const handleSecondaryTabChange = useCallback((tabId: string) => {
    setActiveSecondaryTabId(tabId);
    setFocusedPanel('secondary');
  }, []);

  // Split view management
  const openInSplitView = useCallback((tab: Tab) => {
    setSecondaryTabs(prevTabs => {
      const exists = prevTabs.find(t => t.id === tab.id);
      if (exists) {
        setActiveSecondaryTabId(tab.id);
        setFocusedPanel('secondary');
        return requestPage(prevTabs, tab.id, splitViewOpen ? activeSecondaryTabId : '', tab.openAt?.page);
      }
      setActiveSecondaryTabId(tab.id);
      setFocusedPanel('secondary');
      return [...prevTabs, tab];
    });
    onSplitViewChange(true);
  }, [onSplitViewChange, splitViewOpen, activeSecondaryTabId]);

  const closeSecondaryTab = useCallback((tabId: string) => {
    setSecondaryTabs(secondaryTabs.filter((tab) => tab.id !== tabId));
    setActiveSecondaryTabId(tabAfterClose(secondaryTabs, activeSecondaryTabId, tabId) ?? '');
  }, [secondaryTabs, activeSecondaryTabId]);

  // Closing the last split tab closes the split; a parent setState must not run inside a state updater
  const secondaryCount = useRef(0);
  useEffect(() => {
    if (secondaryCount.current > 0 && secondaryTabs.length === 0) onSplitViewChange(false);
    secondaryCount.current = secondaryTabs.length;
  }, [secondaryTabs.length, onSplitViewChange]);

  // Listen for note title changes
  useEffect(() => {
    const handleNoteTitleChange = (e: CustomEvent) => {
      const { noteId, title } = e.detail;
      const truncatedTitle = title.length > 30 ? `${title.substring(0, 30)}...` : title;

      setTabs(prevTabs =>
        prevTabs.map(tab =>
          tab.noteId === noteId ? { ...tab, title: truncatedTitle } : tab
        )
      );

      setSecondaryTabs(prevTabs =>
        prevTabs.map(tab =>
          tab.noteId === noteId ? { ...tab, title: truncatedTitle } : tab
        )
      );
    };

    window.addEventListener('note-title-changed', handleNoteTitleChange as EventListener);
    return () => window.removeEventListener('note-title-changed', handleNoteTitleChange as EventListener);
  }, []);

  // Listen for note deletion
  useEffect(() => {
    const handleNoteDeleted = (e: CustomEvent) => {
      const { noteId } = e.detail;
      navHistory.forget(`note-${noteId}`);

      setTabs(prevTabs => {
        const tabToClose = prevTabs.find(tab => tab.noteId === noteId);
        if (!tabToClose) return prevTabs;

        if (prevTabs.length === 1) {
          const empty = createEmptyTab();
          setActiveTabId(empty.id);
          return [empty];
        }

        const newTabs = prevTabs.filter(tab => tab.id !== tabToClose.id);
        setActiveTabId(prevActiveId =>
          prevActiveId === tabToClose.id ? newTabs[0].id : prevActiveId
        );
        return newTabs;
      });

      setSecondaryTabs(prevTabs => {
        const tabToClose = prevTabs.find(tab => tab.noteId === noteId);
        if (!tabToClose) return prevTabs;

        const newTabs = prevTabs.filter(tab => tab.id !== tabToClose.id);

        if (newTabs.length === 0) {
          setActiveSecondaryTabId('');
        } else {
          setActiveSecondaryTabId(prevActiveId =>
            prevActiveId === tabToClose.id ? newTabs[0].id : prevActiveId
          );
        }

        return newTabs;
      });
    };

    window.addEventListener('note-deleted', handleNoteDeleted as EventListener);
    return () => window.removeEventListener('note-deleted', handleNoteDeleted as EventListener);
  }, []);

  // Listen for document deletion
  useEffect(() => {
    const handleDocumentDeleted = (e: CustomEvent) => {
      const { documentId } = e.detail;
      navHistory.forget(`doc-${documentId}`);

      setTabs(prevTabs => {
        const tabToClose = prevTabs.find(tab => tab.documentId === documentId);
        if (!tabToClose) return prevTabs;

        if (prevTabs.length === 1) {
          const empty = createEmptyTab();
          setActiveTabId(empty.id);
          return [empty];
        }

        const newTabs = prevTabs.filter(tab => tab.id !== tabToClose.id);
        setActiveTabId(prevActiveId =>
          prevActiveId === tabToClose.id ? newTabs[0].id : prevActiveId
        );
        return newTabs;
      });

      setSecondaryTabs(prevTabs => {
        const tabToClose = prevTabs.find(tab => tab.documentId === documentId);
        if (!tabToClose) return prevTabs;

        const newTabs = prevTabs.filter(tab => tab.id !== tabToClose.id);
        if (activeSecondaryTabId === tabToClose.id && newTabs.length > 0) {
          setActiveSecondaryTabId(newTabs[0].id);
        }
        return newTabs;
      });
    };

    window.addEventListener('document-deleted', handleDocumentDeleted as EventListener);
    return () => window.removeEventListener('document-deleted', handleDocumentDeleted as EventListener);
  }, [activeSecondaryTabId]);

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
      // the tab may have been closed since
      const withTab = (prev: Tab[]): Tab[] => (prev.some((t) => t.id === tab.id) ? prev : [...prev, tab]);
      if (view) restoreView(pane, tab.id, view);
      if (pane === 'secondary') {
        setSecondaryTabs(withTab);
        setActiveSecondaryTabId(tab.id);
        onSplitViewChange(true);
      } else {
        setTabs(withTab);
        setActiveTabId(tab.id);
      }
      setFocusedPanel(pane);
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
  }, [onSplitViewChange]);

  // Listen for split view requests
  useEffect(() => {
    const handleOpenNoteSplitView = (e: CustomEvent) => {
      const { noteId, title } = e.detail;
      openInSplitView(createNoteTab(noteId, title));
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
        setFocusedPanel(shown);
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
  }, [openInSplitView, tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen]);

  const addNewTab = useCallback(() => {
    const newTab = createEmptyTab();

    // Add to focused panel in split view
    if (splitViewOpen && focusedPanel === 'secondary') {
      setSecondaryTabs([...secondaryTabs, newTab]);
      setActiveSecondaryTabId(newTab.id);
    } else {
      // Default: add to primary panel
      setTabs([...tabs, newTab]);
      setActiveTabId(newTab.id);
      setFocusedPanel('primary');
    }
  }, [tabs, secondaryTabs, splitViewOpen, focusedPanel]);

  const closeTab = useCallback((tabId: string) => {
    // the window always keeps a tab: the last one makes way for an empty one
    if (tabs.length === 1 && tabs[0].type === 'welcome') return;
    const rest = tabs.filter((tab) => tab.id !== tabId);
    const newTabs = rest.length > 0 ? rest : [createEmptyTab()];
    setTabs(newTabs);
    // Clear position tracking for closed tab
    tabPositionTracker.clearPosition(tabId);
    setActiveTabId(tabAfterClose(tabs, activeTabId, tabId) ?? newTabs[0].id);
  }, [tabs, activeTabId]);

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
      const direction = e.shiftKey ? -1 : 1;
      if (inSecondary) setActiveSecondaryTabId((id) => cycleTab(secondaryTabs, id, direction) ?? id);
      else setActiveTabId((id) => cycleTab(tabs, id, direction) ?? id);
    };
    // capture: the note editor has its own Tab
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen, focusedPanel, closeTab, closeSecondaryTab]);

  const insertOrReplaceWelcomeTab = (prevTabs: Tab[], currentActiveId: string, newTab: Tab): Tab[] => {
    const activeIdx = prevTabs.findIndex((t) => t.id === currentActiveId);
    if (activeIdx !== -1 && prevTabs[activeIdx].type === 'welcome') {
      const next = [...prevTabs];
      next[activeIdx] = newTab;
      return next;
    }
    if (prevTabs.length === 1 && prevTabs[0].type === 'welcome') {
      return [newTab];
    }
    return [...prevTabs, newTab];
  };

  const openDocumentTab = useCallback((documentId: string, title: string, page?: number, pane = focusedPanel) => {
    const tabId = `doc-${documentId}`;

    if (splitViewOpen && pane === 'secondary') {
      setFocusedPanel('secondary');
      setSecondaryTabs(prevTabs => {
        const existingTab = prevTabs.find(tab => tab.id === tabId);
        if (existingTab) {
          setActiveSecondaryTabId(tabId);
          if (typeof page === 'number' && page >= 1) {
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page } }));
            }, 0);
          }
          return requestPage(prevTabs, tabId, activeSecondaryTabId, page);
        }

        const newTab = createDocumentTab(documentId, title, page);
        setActiveSecondaryTabId(newTab.id);
        return insertOrReplaceWelcomeTab(prevTabs, activeSecondaryTabId, newTab);
      });
    } else {
      setTabs(prevTabs => {
        const existingTab = prevTabs.find(tab => tab.id === tabId);
        if (existingTab) {
          setActiveTabId(tabId);
          setFocusedPanel('primary');
          if (typeof page === 'number' && page >= 1) {
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page } }));
            }, 0);
          }
          return requestPage(prevTabs, tabId, activeTabId, page);
        }

        const newTab = createDocumentTab(documentId, title, page);
        setActiveTabId(newTab.id);
        setFocusedPanel('primary');
        return insertOrReplaceWelcomeTab(prevTabs, activeTabId, newTab);
      });
    }
  }, [splitViewOpen, focusedPanel, activeTabId, activeSecondaryTabId]);

  const openNoteTab = useCallback((noteId: string, title?: string) => {
    const tabId = `note-${noteId}`;

    // Open in focused panel when split view is active
    if (splitViewOpen && focusedPanel === 'secondary') {
      setSecondaryTabs(prevTabs => {
        const existingTab = prevTabs.find(tab => tab.id === tabId);
        if (existingTab) {
          setActiveSecondaryTabId(tabId);
          return prevTabs;
        }

        const newTab = createNoteTab(noteId, title || 'Untitled');
        setActiveSecondaryTabId(newTab.id);
        return insertOrReplaceWelcomeTab(prevTabs, activeSecondaryTabId, newTab);
      });
    } else {
      setTabs(prevTabs => {
        const existingTab = prevTabs.find(tab => tab.id === tabId);
        if (existingTab) {
          setActiveTabId(tabId);
          setFocusedPanel('primary');
          return prevTabs;
        }

        const newTab = createNoteTab(noteId, title || 'Untitled');
        setActiveTabId(newTab.id);
        setFocusedPanel('primary');
        return insertOrReplaceWelcomeTab(prevTabs, activeTabId, newTab);
      });
    }
  }, [splitViewOpen, focusedPanel, activeTabId, activeSecondaryTabId]);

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

      const newTab = createNoteTab(newNote.id, newTitle);
      setTabs(prevTabs => insertOrReplaceWelcomeTab(prevTabs, activeTabId, newTab));
      setActiveTabId(newTab.id);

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
  }, [currentSession, refetch, selectSession, toast, activeTabId]);

  const openSingletonTab = useCallback(
    (type: keyof typeof SINGLETON_TITLES) => {
      const tabId = `tab-${type}`;

      // Focus if already open in either panel
      if (tabs.some((t) => t.id === tabId)) {
        setActiveTabId(tabId);
        setFocusedPanel('primary');
        return;
      }
      if (splitViewOpen && secondaryTabs.some((t) => t.id === tabId)) {
        setActiveSecondaryTabId(tabId);
        setFocusedPanel('secondary');
        return;
      }

      const newTab: Tab = { id: tabId, title: SINGLETON_TITLES[type], type };
      if (splitViewOpen && focusedPanel === 'secondary') {
        setSecondaryTabs((prev) => insertOrReplaceWelcomeTab(prev, activeSecondaryTabId, newTab));
        setActiveSecondaryTabId(tabId);
      } else {
        setTabs((prev) => insertOrReplaceWelcomeTab(prev, activeTabId, newTab));
        setActiveTabId(tabId);
        setFocusedPanel('primary');
      }
    },
    [tabs, secondaryTabs, splitViewOpen, focusedPanel, activeTabId, activeSecondaryTabId]
  );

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

  // Restore tabs from localStorage on mount
  useEffect(() => {
    const restore = async () => {
      const saved = tabStateService.loadState();
      if (!saved || saved.tabs.length === 0) return;

      try {
        const restoredTabs = await restoreTabs(saved.tabs, { keepWelcome: true });
        if (restoredTabs.length > 0) {
          setTabs(restoredTabs);
          const activeTab = restoredTabs.find(t => t.id === saved.activeTabId);
          setActiveTabId(activeTab ? saved.activeTabId : restoredTabs[0].id);
        }

        if (saved.splitViewOpen && saved.secondaryTabs && saved.secondaryTabs.length > 0) {
          const restoredSecondary = await restoreTabs(saved.secondaryTabs, { keepWelcome: false });
          if (restoredSecondary.length > 0) {
            setSecondaryTabs(restoredSecondary);
            const activeSecondary = restoredSecondary.find(t => t.id === saved.activeSecondaryTabId);
            setActiveSecondaryTabId(activeSecondary ? saved.activeSecondaryTabId! : restoredSecondary[0].id);
            onSplitViewChange(true);
          }
        }
      } catch (error) {
        console.error('[TabRestore] Failed to restore tabs:', error);
      }
    };

    restore();
  }, [onSplitViewChange]);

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
