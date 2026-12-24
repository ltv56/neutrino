import type { Tab } from '@/components/layout/TabBar';
import { createEmptyTab, createDocumentTab, createNoteTab } from '@/constants/tabs';
import { noteService } from './notes';
import { documentService } from './documents';
import { tabPositionTracker } from './tabPositionTracker';
import type { TabState } from './tabState';

/** Persisted form of a tab, with the reader position when one is known. */
export function serializeTab(tab: Tab): TabState | null {
  if (tab.type === undefined) return null;
  const position = tabPositionTracker.getPosition(tab.id);
  return {
    id: tab.id,
    type: tab.type,
    title: tab.title,
    documentId: tab.documentId,
    noteId: tab.noteId,
    currentPage: position?.currentPage,
    scrollPosition: position?.scrollPosition,
  };
}

/**
 * Rebuilds tabs from saved state. Documents and notes that no longer exist are dropped.
 * The saved page is ignored on purpose: it can be stale, the viewer reads reading_progress.
 */
export async function restoreTabs(saved: TabState[], options: { keepWelcome: boolean }): Promise<Tab[]> {
  const restored: Tab[] = [];
  for (const state of saved) {
    if (state.type === 'document' && state.documentId) {
      try {
        const doc = await documentService.getById(state.documentId);
        restored.push(createDocumentTab(state.documentId, doc.title));
      } catch (error) {
        console.error('[TabRestore] Failed to restore document:', state.documentId, error);
      }
    } else if (state.type === 'note' && state.noteId) {
      try {
        const note = await noteService.getById(state.noteId);
        if (note) restored.push(createNoteTab(note.id, note.title));
      } catch (error) {
        console.error('[TabRestore] Failed to restore note:', state.noteId, error);
      }
    } else if (state.type === 'welcome' && options.keepWelcome) {
      // older saved states can repeat an id
      const taken = restored.some((t) => t.id === state.id);
      restored.push(createEmptyTab(taken ? undefined : state.id));
    } else if (state.type === 'library' || state.type === 'sessions' || state.type === 'trash' || state.type === 'inbox') {
      restored.push({ id: `tab-${state.type}`, title: state.title, type: state.type });
    }
  }
  return restored;
}
