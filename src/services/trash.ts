import { invoke } from '@tauri-apps/api/core';
import { documentService } from './documents';
import { highlightService, type Removal } from './highlights';

export interface TrashItem {
  id: string;
  kind: 'note' | 'highlight' | 'document';
  title: string;
  deleted_at: string;
  session_title: string | null;
  document_id: string | null;
  document_title: string | null;
  page: number | null;
}

export interface TrashConfig {
  auto_empty_days: number | null;
}

/** Tells the list and the sidebar count that the trash is different now. */
export const TRASH_CHANGED = 'trash-changed';

const changed = (): void => {
  window.dispatchEvent(new Event(TRASH_CHANGED));
};

const documentsChanged = (): void => {
  window.dispatchEvent(new Event('vault:reload-documents'));
  window.dispatchEvent(new Event('session:documents-changed'));
  window.dispatchEvent(new CustomEvent('links-updated', { detail: {} }));
  changed();
};

export const trashService = {
  list(): Promise<TrashItem[]> {
    return invoke<TrashItem[]>('list_trash');
  },

  async restore(noteId: string): Promise<void> {
    try {
      await invoke('restore_note', { noteId });
    } finally {
      // Also after a failure: the note may be restored already, or gone from the trash.
      window.dispatchEvent(new CustomEvent('note-created', { detail: { noteId } }));
      window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));
      changed();
    }
  },

  async moveDocument(documentId: string): Promise<void> {
    await documentService.delete(documentId);
    // closes its tabs
    window.dispatchEvent(new CustomEvent('document-deleted', { detail: { documentId } }));
    documentsChanged();
  },

  async restoreDocument(id: string): Promise<void> {
    try {
      await invoke('restore_document', { id });
    } finally {
      documentsChanged();
    }
  },

  async moveHighlight(id: string): Promise<Removal> {
    const removal = await highlightService.delete(id, true);
    if (removal === 'trashed') changed();
    return removal;
  },

  async restoreHighlight(id: string): Promise<void> {
    try {
      const { document_id: documentId, linked_note_id: noteId } =
        await invoke<{ document_id: string; linked_note_id: string | null }>('restore_highlight', { id });
      window.dispatchEvent(new CustomEvent('highlights-changed', { detail: { documentId } }));
      if (noteId) window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));
    } finally {
      changed();
    }
  },

  async deleteForever(id: string): Promise<void> {
    try {
      await invoke('delete_trashed_item', { id });
    } finally {
      changed();
    }
  },

  async empty(): Promise<void> {
    await invoke('empty_trash');
    changed();
  },

  getSettings(): Promise<TrashConfig> {
    return invoke<TrashConfig>('get_trash_settings');
  },

  async updateSettings(config: TrashConfig): Promise<void> {
    await invoke('update_trash_settings', { config });
    changed();
  },
};
