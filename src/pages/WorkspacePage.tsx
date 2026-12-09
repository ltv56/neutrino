import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Plus, Columns2 } from 'lucide-react';
import ContentPanel from '@/components/layout/ContentPanel';
import SplitView from '@/components/layout/SplitView';
import type { Tab } from '@/components/layout/TabBar';
import { createEmptyTab, createDocumentTab, createNoteTab } from '@/constants/tabs';
import { useSessionsContext } from '@/hooks';
import { noteService, sessionService, documentService, contextService, readingBehaviorTracker, autoContextCapture, phasePersistenceService, documentPositionTracker } from '@/services';
import { tabStateService, type WorkspaceState, type TabState } from '@/services/tabState';
import { tabPositionTracker } from '@/services/tabPositionTracker';
import { useTabStatePersistence } from '@/hooks/useTabStatePersistence';
import { useToast } from '@/contexts/ToastContext';
import Tooltip from '@/components/common/Tooltip';
import type { ContextSnapshot } from '@/types';
import { log } from '../lib/logger';

interface SnapshotEventDetail {
  noteId?: string;
  highlightId?: string;
  pageNumber?: number;
  content?: string;
  documentId?: string;
  documentTitle?: string;
}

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

  const hasNewActivitySinceLoad = useRef(false);

  // Activity tracking for auto-capture (Tier 2)
  const activityCountRef = useRef({ highlights: 0, notes: 0 });

  // Build workspace state with fresh positions
  const getWorkspaceState = React.useCallback((): WorkspaceState => {
    return {
      tabs: tabs
        .filter(tab => tab.type !== undefined)
        .map(tab => {
          const position = tabPositionTracker.getPosition(tab.id);
          return {
            id: tab.id,
            type: tab.type!,
            title: tab.title,
            documentId: tab.documentId,
            noteId: tab.noteId,
            // Include position data if available (PDF only)
            currentPage: position?.currentPage,
            scrollPosition: position?.scrollPosition,
          };
        }),
      activeTabId,
      secondaryTabs: secondaryTabs
        .filter(tab => tab.type !== undefined)
        .map(tab => {
          const position = tabPositionTracker.getPosition(tab.id);
          return {
            id: tab.id,
            type: tab.type!,
            title: tab.title,
            documentId: tab.documentId,
            noteId: tab.noteId,
            currentPage: position?.currentPage,
            scrollPosition: position?.scrollPosition,
          };
        }),
      activeSecondaryTabId,
      splitViewOpen,
      sessionId: currentSession?.id,
    };
  }, [tabs, activeTabId, secondaryTabs, activeSecondaryTabId, splitViewOpen, currentSession]);

  const { saveNow } = useTabStatePersistence(getWorkspaceState);

  // Auto-save workspace state when active tab changes or tabs array changes
  useEffect(() => {
    // Debounce to avoid too many saves
    const timer = setTimeout(() => {
      saveNow();
    }, 500); // Save 500ms after change

    return () => clearTimeout(timer);
  }, [activeTabId, tabs.length, saveNow]);


  // Listen for activity events and update only the relevant part of snapshot
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let pendingSave: (() => Promise<void>) | null = null;

    const updateSnapshotIncremental = async (eventType: string, detail?: SnapshotEventDetail) => {
      if (!currentSession || !detail) {
        return;
      }

      // Debounce to avoid too many writes
      clearTimeout(timer);

      const doSave = async () => {
        try {
          const existingSnapshot = await contextService.getSnapshot(currentSession.id);
          let shouldReset = false;

          if (!hasNewActivitySinceLoad.current && existingSnapshot) {
            // First activity after load → reset old snapshot
            if (existingSnapshot.last_document || existingSnapshot.last_highlight || existingSnapshot.last_note) {
              shouldReset = true;
            }
          }

          let snapshot;
          if (shouldReset || !existingSnapshot) {
            // Reset: create fresh snapshot (clears all old data including AI insights)
            snapshot = contextService.buildSnapshot({
              activeSessionId: currentSession.id,
              sessionGoal: currentSession.goal,
            });
            // NOTE: AI insights are intentionally NOT preserved
            // They will be regenerated on next app close/activity threshold
          } else {
            // Preserve existing snapshot, will update/add activity below
            snapshot = existingSnapshot;

            // Initialize recent arrays from last_* if empty (for backward compatibility)
            if (!snapshot.recent_notes?.length && snapshot.last_note) {
              snapshot.recent_notes = [snapshot.last_note];
            }
            if (!snapshot.recent_highlights?.length && snapshot.last_highlight) {
              snapshot.recent_highlights = [snapshot.last_highlight];
            }
          }

          // Mark that we now have new activity
          hasNewActivitySinceLoad.current = true;

          // Add the new activity data
          if (eventType === 'note-saved') {
            const { noteId } = detail;
            if (!noteId) return;
            const note = await noteService.getById(noteId);
            if (note) {
              const noteInfo = {
                id: note.id,
                title: note.title,
                // Store more content for AI analysis (2000 chars)
                content_preview: note.content.substring(0, 2000),
                created_at: note.created_at,
              };

              // recent_notes is source of truth (keep last 5, avoid duplicates)
              const recentNotes = snapshot.recent_notes || [];
              const existingIndex = recentNotes.findIndex(n => n.id === note.id);
              if (existingIndex >= 0) {
                // Update existing and move to front
                recentNotes.splice(existingIndex, 1);
              }
              recentNotes.unshift(noteInfo);
              snapshot.recent_notes = recentNotes.slice(0, 5);

              // last_note = first element of recent_notes
              snapshot.last_note = snapshot.recent_notes[0];
            }
          } else if (eventType === 'highlight-created') {
            const { highlightId, pageNumber, content } = detail;
            if (!highlightId || pageNumber === undefined) return;
            const highlightInfo = {
              id: highlightId,
              content: content || '',
              note: '',
              page_number: pageNumber,
              created_at: new Date().toISOString(),
            };

            // recent_highlights is source of truth (keep last 5)
            const recentHighlights = snapshot.recent_highlights || [];
            recentHighlights.unshift(highlightInfo);
            snapshot.recent_highlights = recentHighlights.slice(0, 5);

            // last_highlight = first element of recent_highlights
            snapshot.last_highlight = snapshot.recent_highlights[0];
          } else if (eventType === 'pdf:page-change') {
            const { documentId, documentTitle } = detail;
            if (!documentId || !documentTitle) return;
            // Read from centralized tracker (single source of truth, updated immediately by PDFViewer)
            const pageNumber = documentPositionTracker.getPage(documentId) || detail.pageNumber || 1;
            snapshot.last_document = {
              document_id: documentId,
              document_title: documentTitle,
              page_number: pageNumber,
              scroll_position: 0,
            };
          }

          await contextService.saveSnapshot(currentSession.id, snapshot);
        } catch (error) {
          console.error('[ContextSnapshot] Failed to update incrementally:', error);
        } finally {
          pendingSave = null;
        }
      };

      pendingSave = doSave;
      timer = setTimeout(doSave, 2000); // Wait 2s after last activity
    };

    const handleNoteSaved = (event: Event) => {
      if (!currentSession) return;
      readingBehaviorTracker.recordNote();
      updateSnapshotIncremental('note-saved', (event as CustomEvent).detail);

      // Track activity for auto-capture (Tier 2)
      activityCountRef.current.notes += 1;
      autoContextCapture.captureOnActivity(
        currentSession.id,
        currentSession.goal,
        activityCountRef.current.highlights,
        activityCountRef.current.notes
      ).then(captured => {
        if (captured) {
          // Reset counters after successful capture
          activityCountRef.current = { highlights: 0, notes: 0 };
        }
      });
    };

    const handleHighlightCreated = (event: Event) => {
      if (!currentSession) return;
      const detail = (event as CustomEvent).detail;
      const hasNote = detail?.note && detail.note.length > 0;
      readingBehaviorTracker.recordHighlight(hasNote);
      updateSnapshotIncremental('highlight-created', detail);

      // Track activity for auto-capture (Tier 2)
      activityCountRef.current.highlights += 1;
      autoContextCapture.captureOnActivity(
        currentSession.id,
        currentSession.goal,
        activityCountRef.current.highlights,
        activityCountRef.current.notes
      ).then(captured => {
        if (captured) {
          // Reset counters after successful capture
          activityCountRef.current = { highlights: 0, notes: 0 };
        }
      });
    };

    const handlePageChange = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.pageNumber) {
        readingBehaviorTracker.changePage(detail.pageNumber);
      }
      updateSnapshotIncremental('pdf:page-change', detail);
    };

    window.addEventListener('note-saved', handleNoteSaved);
    window.addEventListener('highlight-created', handleHighlightCreated);
    window.addEventListener('pdf:page-change', handlePageChange);

    return () => {
      window.removeEventListener('note-saved', handleNoteSaved);
      window.removeEventListener('highlight-created', handleHighlightCreated);
      window.removeEventListener('pdf:page-change', handlePageChange);
      clearTimeout(timer);
    };
  }, [currentSession]);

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
        return prevTabs;
      }
      setActiveSecondaryTabId(tab.id);
      setFocusedPanel('secondary');
      return [...prevTabs, tab];
    });
    onSplitViewChange(true);
  }, [onSplitViewChange]);

  const closeSecondaryTab = useCallback((tabId: string) => {
    setSecondaryTabs(prevTabs => {
      const newTabs = prevTabs.filter(t => t.id !== tabId);

      if (newTabs.length === 0) {
        onSplitViewChange(false);
        setActiveSecondaryTabId('');
      } else if (activeSecondaryTabId === tabId) {
        setActiveSecondaryTabId(newTabs[0].id);
      }

      return newTabs;
    });
  }, [activeSecondaryTabId, onSplitViewChange]);

  const closeSplitView = useCallback(() => {
    onSplitViewChange(false);
    setSecondaryTabs([]);
    setActiveSecondaryTabId('');
  }, [onSplitViewChange]);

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
          onSplitViewChange(false);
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
  }, [onSplitViewChange]);

  // Listen for document deletion
  useEffect(() => {
    const handleDocumentDeleted = (e: CustomEvent) => {
      const { documentId } = e.detail;

      setTabs(prevTabs => {
        const tabToClose = prevTabs.find(tab => tab.documentId === documentId);
        if (!tabToClose || prevTabs.length === 1) return prevTabs;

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
        } else if (newTabs.length === 0) {
          onSplitViewChange(false);
        }
        return newTabs;
      });
    };

    window.addEventListener('document-deleted', handleDocumentDeleted as EventListener);
    return () => window.removeEventListener('document-deleted', handleDocumentDeleted as EventListener);
  }, [onSplitViewChange, activeSecondaryTabId]);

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

  // Listen for split view requests
  useEffect(() => {
    const handleOpenNoteSplitView = (e: CustomEvent) => {
      const { noteId, title } = e.detail;
      openInSplitView(createNoteTab(noteId, title));
    };

    const handleOpenDocumentSplitView = (e: CustomEvent) => {
      const { documentId, title, page } = e.detail;
      openInSplitView(createDocumentTab(documentId, title, page));
      if (typeof page === 'number' && page >= 1) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page } }));
        }, 0);
      }
    };

    window.addEventListener('open-note-split-view', handleOpenNoteSplitView as EventListener);
    window.addEventListener('open-document-split-view', handleOpenDocumentSplitView as EventListener);

    return () => {
      window.removeEventListener('open-note-split-view', handleOpenNoteSplitView as EventListener);
      window.removeEventListener('open-document-split-view', handleOpenDocumentSplitView as EventListener);
    };
  }, [openInSplitView]);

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

  const closeTab = (tabId: string) => {
    if (tabs.length === 1) return;
    const newTabs = tabs.filter(tab => tab.id !== tabId);
    setTabs(newTabs);
    // Clear position tracking for closed tab
    tabPositionTracker.clearPosition(tabId);
    if (activeTabId === tabId) {
      setActiveTabId(newTabs[0].id);
    }
  };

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

  const openDocumentTab = useCallback((documentId: string, title: string, page?: number) => {
    const tabId = `doc-${documentId}`;

    // Open in focused panel when split view is active
    if (splitViewOpen && focusedPanel === 'secondary') {
      setSecondaryTabs(prevTabs => {
        const existingTab = prevTabs.find(tab => tab.id === tabId);
        if (existingTab) {
          setActiveSecondaryTabId(tabId);
          if (typeof page === 'number' && page >= 1) {
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page } }));
            }, 0);
          }
          return prevTabs;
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
          return prevTabs;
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
    (type: 'library' | 'sessions') => {
      const titles: Record<'library' | 'sessions', string> = {
        library: 'Library',
        sessions: 'Sessions',
      };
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

      const newTab: Tab = { id: tabId, title: titles[type], type };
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
      const { documentId, title, page } = e.detail;
      openDocumentTab(documentId, title, page);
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

    window.addEventListener('workspace:open-document', handleOpenDocument as EventListener);
    window.addEventListener('workspace:open-note', handleOpenNote as EventListener);
    window.addEventListener('workspace:create-note', handleCreateNote as EventListener);
    window.addEventListener('workspace:open-library', handleOpenLibrary);
    window.addEventListener('workspace:open-sessions', handleOpenSessions);

    return () => {
      window.removeEventListener('workspace:open-document', handleOpenDocument as EventListener);
      window.removeEventListener('workspace:open-note', handleOpenNote as EventListener);
      window.removeEventListener('workspace:create-note', handleCreateNote as EventListener);
      window.removeEventListener('workspace:open-library', handleOpenLibrary);
      window.removeEventListener('workspace:open-sessions', handleOpenSessions);
    };
  }, [openDocumentTab, openNoteTab, createNewNote, openSingletonTab]);

  // Restore tabs from localStorage on mount
  useEffect(() => {
    const restoreTabs = async () => {
      const saved = tabStateService.loadState();
      if (!saved || saved.tabs.length === 0) {
        return;
      }

      try {
        const restoredTabs: Tab[] = [];

        // no page here: a saved tab page can be stale, the viewer reads reading_progress
        for (const tabState of saved.tabs) {
          if (tabState.type === 'document' && tabState.documentId) {
            try {
              const doc = await documentService.getById(tabState.documentId);
              const tab = createDocumentTab(tabState.documentId, doc.title);
              restoredTabs.push(tab);
            } catch (error) {
              console.error('[TabRestore] Failed to restore document:', tabState.documentId, error);
            }
          } else if (tabState.type === 'note' && tabState.noteId) {
            try {
              const note = await noteService.getById(tabState.noteId);
              if (note) {
                restoredTabs.push(createNoteTab(note.id, note.title));
              }
            } catch (error) {
              console.error('[TabRestore] Failed to restore note:', tabState.noteId, error);
            }
          } else if (tabState.type === 'welcome') {
            // older saved states can repeat an id
            const taken = restoredTabs.some(t => t.id === tabState.id);
            restoredTabs.push(createEmptyTab(taken ? undefined : tabState.id));
          } else if (tabState.type === 'library' || tabState.type === 'sessions') {
            restoredTabs.push({ id: `tab-${tabState.type}`, title: tabState.title, type: tabState.type });
          }
        }

        if (restoredTabs.length > 0) {
          setTabs(restoredTabs);
          const activeTab = restoredTabs.find(t => t.id === saved.activeTabId);
          setActiveTabId(activeTab ? saved.activeTabId : restoredTabs[0].id);
        }

        // Restore secondary tabs if split view was open
        if (saved.splitViewOpen && saved.secondaryTabs && saved.secondaryTabs.length > 0) {
          const restoredSecondaryTabs: Tab[] = [];

          for (const tabState of saved.secondaryTabs) {
            if (tabState.type === 'document' && tabState.documentId) {
              try {
                const doc = await documentService.getById(tabState.documentId);
                const tab = createDocumentTab(tabState.documentId, doc.title);
                restoredSecondaryTabs.push(tab);
              } catch (error) {
                console.error('[TabRestore] Failed to restore secondary document:', tabState.documentId, error);
              }
            } else if (tabState.type === 'note' && tabState.noteId) {
              try {
                const note = await noteService.getById(tabState.noteId);
                if (note) {
                  restoredSecondaryTabs.push(createNoteTab(note.id, note.title));
                }
              } catch (error) {
                console.error('[TabRestore] Failed to restore secondary note:', tabState.noteId, error);
              }
            } else if (tabState.type === 'library' || tabState.type === 'sessions') {
              restoredSecondaryTabs.push({ id: `tab-${tabState.type}`, title: tabState.title, type: tabState.type });
            }
          }

          if (restoredSecondaryTabs.length > 0) {
            setSecondaryTabs(restoredSecondaryTabs);
            const activeSecondaryTab = restoredSecondaryTabs.find(t => t.id === saved.activeSecondaryTabId);
            setActiveSecondaryTabId(activeSecondaryTab ? saved.activeSecondaryTabId! : restoredSecondaryTabs[0].id);
            onSplitViewChange(true);
          }
        }
      } catch (error) {
        console.error('[TabRestore] Failed to restore tabs:', error);
      }
    };

    restoreTabs();
  }, [onSplitViewChange]);

  // Expose manual save for debugging
  useEffect(() => {
    window.__debugSaveTabState = saveNow;
  }, [saveNow]);

  // Auto-capture context on app close (Tier 1 - Primary)
  useEffect(() => {
    if (!currentSession) return;

    // Cleanup function runs when component unmounts (app closes)
    return () => {
      log.debug('[AutoCapture] App closing, triggering auto-capture...');
      // Use void to ignore promise - this is fire-and-forget on unmount
      void autoContextCapture.captureOnClose(currentSession.id, currentSession.goal);
    };
  }, [currentSession]);

  // Initialize Phase Persistence Service for offline-first phase saving
  useEffect(() => {
    if (currentSession) {
      phasePersistenceService.init(currentSession.id);
    }

    return () => {
      phasePersistenceService.cleanup();
    };
  }, [currentSession?.id]);

  // the first activity in a session starts a fresh snapshot
  useEffect(() => {
    hasNewActivitySinceLoad.current = false;
  }, [currentSession]);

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

        {splitViewOpen && secondaryTabs.length > 0 ? (
          <SplitView
            primaryContent={
              <ContentPanel
                tabs={tabs}
                activeTabId={activeTabId}
                onTabChange={handlePrimaryTabChange}
                onTabClose={closeTab}
                isRightmost={false}
                isFocused={focusedPanel === 'primary'}
                onFocus={handlePrimaryFocus}
              />
            }
            secondaryContent={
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
            }
          />
        ) : (
          <ContentPanel
            tabs={tabs}
            activeTabId={activeTabId}
            onTabChange={handlePrimaryTabChange}
            onTabClose={closeTab}
            isRightmost={true}
            isFocused={false}
          />
        )}
      </div>
    </div>
  );
};

export default WorkspacePage;
