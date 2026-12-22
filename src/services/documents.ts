import { invoke } from '@tauri-apps/api/core';
import type { Document, SessionDocument } from '@/types';
import { indexDocumentPages } from './pdfIndexing';
import { askTrashedImport, type TrashedChoice } from '@/lib/trashedImport';

export interface DocumentSearchResult {
  id: string;
  title: string;
  content_type: string;
  session_id?: string;
  session_name?: string;
  created_at: string;
}

// Field names match Rust DocumentIdentifiers (snake_case)
export interface DocumentIdentifiers {
  doi: string | null;
  arxiv_id: string | null;
}

// Field names match the Rust ImportOutcome (snake_case)
export interface ImportOutcome {
  document: Document;
  created: boolean;
  added_to_session: boolean;
  restored: boolean;
}

export function alreadyInLibraryMessage(outcome: ImportOutcome): string {
  const found = outcome.restored ? 'Restored from Trash' : 'Already in your library';
  return outcome.added_to_session ? `${found}, added to this session` : found;
}

/**
 * Document Service - Database Layer
 * Handles all document database operations.
 */
export const documentService = {
  /**
   * Create document record in database
   * NOTE: Documents are now independent entities. Use addToSession() to link to a session.
   */
  async create(
    title: string,
    filePath: string,
    contentType: string,
    metadata?: string
  ): Promise<Document> {
    return await invoke('create_document', {
      title,
      filePath,
      contentType,
      metadata,
    });
  },

  /**
   * Transaction: Create session with documents
   */
  async createWithSession(
    title: string,
    goal: string | undefined,
    documents: Array<{ title: string; file_path: string; content_type: string }>
  ) {
    return await invoke('create_session_with_documents', {
      title,
      goal,
      documents,
    });
  },

  /**
   * Delete all documents from database
   */
  async deleteAll(): Promise<number> {
    return await invoke('delete_all_documents');
  },

  /**
   * Delete specific document by ID
   */
  async delete(id: string): Promise<boolean> {
    return await invoke('delete_document', { id });
  },

  /**
   * Get all documents
   */
  async getAll(): Promise<Document[]> {
    return await invoke('get_all_documents');
  },

  /**
   * Get document by ID
   */
  async getById(id: string): Promise<Document> {
    return await invoke('get_document_by_id', { id });
  },

  /**
   * Get documents by session ID
   */
  async getBySession(sessionId: string): Promise<Document[]> {
    return await invoke('get_documents_by_session', { sessionId });
  },

  async getIdentifiers(documentId: string): Promise<DocumentIdentifiers> {
    return await invoke('get_document_identifiers', { documentId });
  },

  async findByIdentifier(params: { doi?: string; arxivId?: string }): Promise<Document | null> {
    return await invoke('find_document_by_identifier', {
      doi: params.doi ?? null,
      arxivId: params.arxivId ?? null,
    });
  },

  /**
   * Import a PDF, deduplicated by content hash (backend does copy, metadata and linking).
   * Null when the PDF is in the Trash and the user skipped it.
   */
  async importPDF(sourcePath: string, sessionId?: string | null): Promise<ImportOutcome | null> {
    const run = (onTrashed: TrashedChoice): Promise<ImportOutcome | { trashed_title: string }> =>
      invoke('import_document', { sourcePath, sessionId: sessionId ?? null, onTrashed });

    let outcome = await run(null);
    if ('trashed_title' in outcome) {
      const choice = await askTrashedImport(outcome.trashed_title);
      if (!choice) return null;
      outcome = await run(choice);
      if ('trashed_title' in outcome) throw new Error('The PDF is still in the Trash');
      if (outcome.restored) {
        window.dispatchEvent(new CustomEvent('links-updated', { detail: {} }));
      }
    }
    // Index page text in the background so library FTS covers PDF contents
    void indexDocumentPages(outcome.document.id);
    return outcome;
  },

  /**
   * Update reading progress (page number) for a document
   */
  async updateReadingProgress(id: string, pageNum: number): Promise<void> {
    return await invoke('update_document_reading_progress', {
      id,
      progress: pageNum,
    });
  },

  /**
   * Search documents using Full-Text Search (FTS5)
   * Query syntax supports: "word", "phrase in quotes", word*, -exclude, column:word
   */
  async search(query: string): Promise<Document[]> {
    return await invoke('search_documents', { query });
  },

  /**
   * Search documents with session context (for command palette)
   * Returns documents with session information for grouping
   * Supports filtering by: file_filter, path_filter, type_filter, in_filter
   * Supports negation for all filters
   */
  async searchWithContext(
    query: string,
    fileFilter?: string,
    fileNegate?: boolean,
    pathFilter?: string,
    pathNegate?: boolean,
    typeFilter?: string,
    typeNegate?: boolean,
    inFilter?: string,
    inNegate?: boolean,
    currentSessionId?: string
  ): Promise<DocumentSearchResult[]> {
    return await invoke('search_documents_with_context', {
      query,
      fileFilter,
      fileNegate,
      pathFilter,
      pathNegate,
      typeFilter,
      typeNegate,
      inFilter,
      inNegate,
      currentSessionId,
    });
  },

  // ========== Session-Document Relationship Methods ==========

  /**
   * Add a document to a session
   */
  async addToSession(
    sessionId: string,
    documentId: string,
    notes?: string
  ): Promise<SessionDocument> {
    return await invoke('add_document_to_session', {
      sessionId,
      documentId,
      notes,
    });
  },

  /**
   * Remove a document from a session
   */
  async removeFromSession(sessionId: string, documentId: string): Promise<boolean> {
    return await invoke('remove_document_from_session', {
      sessionId,
      documentId,
    });
  },

  /**
   * Update notes for a document in a session
   */
  async updateSessionNotes(
    sessionId: string,
    documentId: string,
    notes: string | null
  ): Promise<boolean> {
    return await invoke('update_session_document_notes', {
      sessionId,
      documentId,
      notes,
    });
  },
};
