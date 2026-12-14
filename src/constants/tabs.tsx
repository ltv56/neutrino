import type { Tab } from '@/components/layout/TabBar';
import HomeTab from '@/components/welcome/HomeTab';

let emptyTabCount = 0;

export const createEmptyTab = (id?: string): Tab => ({
  id: id ?? `empty-${Date.now()}-${emptyTabCount++}`,
  title: 'New tab',
  type: 'welcome',
  content: <HomeTab />,
});

export const createDocumentTab = (documentId: string, title: string, page?: number): Tab => ({
  id: `doc-${documentId}`,
  title: title.length > 30 ? `${title.substring(0, 30)}...` : title,
  type: 'document',
  documentId,
  openAt: page ? { page } : undefined,
});

/**
 * A link to a document whose tab is hidden: the page waits on the tab until the viewer mounts.
 * A shown viewer is moved by the pdf:jump-to-page event, and changing its tab would reload it.
 */
export const requestPage = (tabs: Tab[], tabId: string, shownTabId: string, page?: number): Tab[] =>
  !page || tabId === shownTabId ? tabs : tabs.map((t) => (t.id === tabId ? { ...t, openAt: { page } } : t));

export const createNoteTab = (noteId: string | null, title?: string): Tab => {
  const displayTitle = title || 'Untitled';
  return {
    id: noteId ? `note-${noteId}` : `note-new-${Date.now()}`,
    title: displayTitle.length > 30 ? `${displayTitle.substring(0, 30)}...` : displayTitle,
    type: 'note',
    noteId: noteId || undefined,
  };
};
