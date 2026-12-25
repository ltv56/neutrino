import { useCallback, useEffect, useRef, useState } from 'react';
import type { Tab } from '@/components/layout/TabBar';
import { createDocumentTab, createEmptyTab, createNoteTab, requestPage } from '@/constants/tabs';
import { navHistory } from '@/lib/navHistory';
import type { Pane } from '@/lib/pdfViews';
import { cycleTab, tabAfterClose } from '@/lib/tabNavigation';
import { tabPositionTracker } from '@/services/tabPositionTracker';
import { restoreTabs } from '@/services/tabRestore';
import { tabStateService } from '@/services/tabState';

const SINGLETON_TITLES = { inbox: 'Inbox', library: 'Library', sessions: 'Sessions', trash: 'Trash' } as const;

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

/** The tabs of the workspace, in one pane or two, and the ways to open and close them. */
export function useWorkspaceTabs(splitViewOpen: boolean, onSplitViewChange: (isOpen: boolean) => void) {
  const [initialTab] = useState(() => createEmptyTab());
  const [tabs, setTabs] = useState<Tab[]>([initialTab]);
  const [activeTabId, setActiveTabId] = useState(initialTab.id);

  const [secondaryTabs, setSecondaryTabs] = useState<Tab[]>([]);
  const [activeSecondaryTabId, setActiveSecondaryTabId] = useState<string>('');
  const [focusedPanel, setFocusedPanel] = useState<'primary' | 'secondary'>('primary');

  const handlePrimaryFocus = useCallback(() => {
    setFocusedPanel('primary');
  }, []);

  const handleSecondaryFocus = useCallback(() => {
    setFocusedPanel('secondary');
  }, []);

  const handlePrimaryTabChange = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    setFocusedPanel('primary');
  }, []);

  const handleSecondaryTabChange = useCallback((tabId: string) => {
    setActiveSecondaryTabId(tabId);
    setFocusedPanel('secondary');
  }, []);

  const openInSplitView = useCallback((tab: Tab) => {
    setSecondaryTabs((prev) =>
      prev.some((t) => t.id === tab.id)
        ? requestPage(prev, tab.id, splitViewOpen ? activeSecondaryTabId : '', tab.openAt?.page)
        : [...prev, tab]
    );
    setActiveSecondaryTabId(tab.id);
    setFocusedPanel('secondary');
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

  // Nothing but the new list may happen in the updaters: React can run one again much later
  const showTab = useCallback((tab: Tab, pane: Pane) => {
    const isSecondary = pane === 'secondary';
    const shownId = isSecondary ? activeSecondaryTabId : activeTabId;
    (isSecondary ? setSecondaryTabs : setTabs)((prev) =>
      prev.some((t) => t.id === tab.id)
        ? requestPage(prev, tab.id, shownId, tab.openAt?.page)
        : insertOrReplaceWelcomeTab(prev, shownId, tab)
    );
    (isSecondary ? setActiveSecondaryTabId : setActiveTabId)(tab.id);
    setFocusedPanel(pane);
  }, [activeTabId, activeSecondaryTabId]);

  const focusedPane: Pane = splitViewOpen ? focusedPanel : 'primary';

  const openDocumentTab = useCallback((documentId: string, title: string, page?: number, pane = focusedPane) => {
    const tab = createDocumentTab(documentId, title, page);
    showTab(tab, pane);
    if (typeof page === 'number' && page >= 1 && (pane === 'secondary' ? secondaryTabs : tabs).some((t) => t.id === tab.id)) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('pdf:jump-to-page', { detail: { documentId, page } }));
      }, 0);
    }
  }, [focusedPane, showTab, tabs, secondaryTabs]);

  const openNoteTab = useCallback((noteId: string, title?: string) => {
    showTab(createNoteTab(noteId, title), focusedPane);
  }, [focusedPane, showTab]);

  /** A note made just now opens on the left and leaves the focus where it was. */
  const showNewNote = useCallback((tab: Tab) => {
    setTabs((prev) => insertOrReplaceWelcomeTab(prev, activeTabId, tab));
    setActiveTabId(tab.id);
  }, [activeTabId]);

  /** Shows a tab again, which may have been closed since. */
  const revisitTab = useCallback((tab: Tab, pane: Pane) => {
    const withTab = (prev: Tab[]): Tab[] => (prev.some((t) => t.id === tab.id) ? prev : [...prev, tab]);
    if (pane === 'secondary') {
      setSecondaryTabs(withTab);
      setActiveSecondaryTabId(tab.id);
      onSplitViewChange(true);
    } else {
      setTabs(withTab);
      setActiveTabId(tab.id);
    }
    setFocusedPanel(pane);
  }, [onSplitViewChange]);

  const showNextTab = useCallback((pane: Pane, direction: 1 | -1) => {
    if (pane === 'secondary') setActiveSecondaryTabId((id) => cycleTab(secondaryTabs, id, direction) ?? id);
    else setActiveTabId((id) => cycleTab(tabs, id, direction) ?? id);
  }, [tabs, secondaryTabs]);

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

  return {
    tabs,
    activeTabId,
    secondaryTabs,
    activeSecondaryTabId,
    focusedPanel,
    focusPane: setFocusedPanel,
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
  };
}
