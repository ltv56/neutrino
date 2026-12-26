import { invoke } from '@tauri-apps/api/core';

export interface Note {
  id: string;
  title: string;
  content: string;
  session_id?: string;
  document_id?: string;
  folder_id?: string;
  note_type: string;
  created_at: string;
  updated_at: string;
}

export interface Folder {
  id: string;
  name: string;
  parent_folder_id?: string;
  session_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface NoteTitleHit {
  id: string;
  title: string;
}

export interface NoteSearchResult {
  id: string;
  title: string;
  content_preview: string;
  session_id?: string;
  session_name?: string;
  document_id?: string;
  note_type: string;
  created_at: string;
  updated_at: string;
}

export interface DatabaseIntegrityCheck {
  is_ok: boolean;
  errors: string[];
  warnings: string[];
}

// Writes on their way, by note: an editor can close and another open the same note before its last save lands
const writes = new Map<string, Promise<unknown>>();

function trackWrite(noteId: string, write: Promise<void>): Promise<void> {
  const all = Promise.allSettled([writes.get(noteId), write]).then(() => {
    if (writes.get(noteId) === all) writes.delete(noteId);
  });
  writes.set(noteId, all);
  return write;
}

export const noteService = {
  // Resolves to the written path, or null when the save dialog is cancelled.
  async exportMarkdown(title: string, content: string): Promise<string | null> {
    return invoke<string | null>('export_note_markdown', { title, content });
  },

  /**
   * Create a new note
   */
  async create(
    sessionId: string | null,
    documentId: string | null,
    folderId: string | null,
    title: string,
    content: string,
    noteType: string = 'concept'
  ): Promise<Note> {
    return await invoke('create_note', {
      sessionId,
      documentId,
      folderId,
      title,
      content,
      noteType,
    });
  },

  /**
   * Get note by ID
   */
  async getById(noteId: string): Promise<Note | null> {
    await writes.get(noteId);
    return await invoke('get_note', { noteId });
  },

  /**
   * Get all notes (optionally filtered by session)
   */
  async getAll(sessionId?: string | null): Promise<Note[]> {
    return await invoke('get_notes', { sessionId: sessionId || null });
  },

  /**
   * Update note
   */
  async update(noteId: string, title: string, content: string): Promise<void> {
    try {
      return await trackWrite(noteId, invoke('update_note', { noteId, title, content }));
    } catch (err) {
      // If database error, check integrity
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (
        errorMessage.includes('malformed') ||
        errorMessage.includes('corrupt')
      ) {
        console.error(
          '[noteService] Database corruption detected, running integrity check...'
        );
        try {
          const integrityCheck = await this.checkIntegrity();
          console.error(
            '[noteService] Integrity check result:',
            integrityCheck
          );
        } catch (integrityErr) {
          console.error(
            '[noteService] Failed to run integrity check:',
            integrityErr
          );
        }
      }
      throw err;
    }
  },

  /**
   * Delete note
   */
  async delete(noteId: string): Promise<boolean> {
    return await invoke('delete_note', { noteId });
  },

  /**
   * Check database integrity
   */
  async checkIntegrity(): Promise<DatabaseIntegrityCheck> {
    return await invoke('check_database_integrity');
  },

  /** Prefix search on note titles only (notes_fts), best match first. */
  async searchTitles(query: string, limit = 10): Promise<NoteTitleHit[]> {
    return await invoke('search_note_titles', { query, limit });
  },

  /**
   * Search notes using Full-Text Search (FTS5)
   * Backend automatically transforms query for prefix matching
   * Returns NoteSearchResult with content_preview and session_name for UI
   * Supports filtering by: type_filter (note_type), in_filter (location filter)
   * Supports negation for all filters
   */
  async search(
    query: string,
    typeFilter?: string,
    typeNegate?: boolean,
    inFilter?: string,
    inNegate?: boolean,
    currentSessionId?: string
  ): Promise<NoteSearchResult[]> {
    return await invoke('search_notes', {
      query,
      typeFilter,
      typeNegate,
      inFilter,
      inNegate,
      currentSessionId,
    });
  },

};

export const folderService = {
  /**
   * Create a new folder scoped to a session
   */
  async create(
    name: string,
    parentFolderId?: string | null,
    sessionId?: string | null
  ): Promise<Folder> {
    return await invoke('create_folder', {
      name,
      parentFolderId: parentFolderId || null,
      sessionId: sessionId || null,
    });
  },

  /**
   * Get folders (filtered by session when sessionId is provided)
   */
  async getAll(sessionId?: string | null): Promise<Folder[]> {
    return await invoke('get_folders', { sessionId: sessionId || null });
  },

  /**
   * Get folder by ID
   */
  async getById(folderId: string): Promise<Folder | null> {
    return await invoke('get_folder', { folderId });
  },

  /**
   * Update folder name
   */
  async update(folderId: string, name: string): Promise<void> {
    return await invoke('update_folder', { folderId, name });
  },

  /**
   * Delete folder
   */
  async delete(folderId: string): Promise<boolean> {
    return await invoke('delete_folder', { folderId });
  },
};
