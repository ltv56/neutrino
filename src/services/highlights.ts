import { invoke } from '@tauri-apps/api/core';
import type { Highlight, HighlightPosition } from '@/types';

export interface TextAnchor {
  page: number;
  exact: string;
  prefix: string;
  suffix: string;
  start: number;
  end: number;
}

export type AnchorMatchKind = 'exact' | 'normalized' | 'page_shifted' | 'fuzzy_drift' | 'orphaned';

export interface ResolvedAnchor {
  status: AnchorMatchKind;
  page: number | null;
  start: number | null;
  end: number | null;
  matched_text: string | null;
}

export interface HighlightAnchorResolution {
  highlight_id: string;
  doc_hash: string | null;
  anchor: TextAnchor;
  resolution: ResolvedAnchor;
}

/** 'trashed' only for a highlight with a comment or a note link. */
export type Removal = 'trashed' | 'deleted' | 'missing';

/** A highlight was made, changed or deleted, in whichever pane. */
export const HIGHLIGHTS_SAVED = 'highlights-saved';

async function announce<T>(write: Promise<T>): Promise<T> {
  const result = await write;
  window.dispatchEvent(new Event(HIGHLIGHTS_SAVED));
  return result;
}

export const highlightService = {
  /**
   * Create a new highlight
   */
  async create(
    documentId: string,
    pageNumber: number,
    position: HighlightPosition,
    content?: string,
    color?: string,
    kind?: 'comment',
    sessionId?: string
  ): Promise<Highlight> {
    const positionJson = JSON.stringify(position);

    const result = await announce(
      invoke<Highlight>('create_highlight', {
        documentId,
        pageNumber,
        positionData: positionJson,
        content,
        color,
        kind,
        sessionId: sessionId ?? null,
      })
    );

    // Parse JSON fields
    if (result.position_data) {
      result.position_data = JSON.parse(result.position_data as unknown as string);
    }
    if (result.metadata) {
      result.metadata = JSON.parse(result.metadata as unknown as string);
    }

    return result;
  },

  /**
   * Get highlights for a specific page
   */
  async getByPage(documentId: string, pageNumber: number): Promise<Highlight[]> {
    const results = await invoke<Highlight[]>('get_highlights_by_page', {
      documentId,
      pageNumber,
    });

    // Parse JSON fields for each highlight
    return results.map((h) => ({
      ...h,
      position_data: typeof h.position_data === 'string' ? JSON.parse(h.position_data) : h.position_data,
      metadata: h.metadata && typeof h.metadata === 'string' ? JSON.parse(h.metadata) : h.metadata,
    }));
  },

  /**
   * Get all highlights for a document
   */
  async getByDocument(documentId: string): Promise<Highlight[]> {
    const results = await invoke<Highlight[]>('get_highlights_by_document', {
      documentId,
    });

    // Parse JSON fields for each highlight
    return results.map((h) => ({
      ...h,
      position_data: typeof h.position_data === 'string' ? JSON.parse(h.position_data) : h.position_data,
      metadata: h.metadata && typeof h.metadata === 'string' ? JSON.parse(h.metadata) : h.metadata,
    }));
  },

  /**
   * Update the note on a highlight
   */
  async updateNote(id: string, note: string): Promise<void> {
    await announce(invoke('update_highlight_note', { id, note }));
  },

  async updateColor(id: string, color: string): Promise<void> {
    await announce(invoke('update_highlight_color', { id, color }));
  },

  /**
   * Delete a highlight
   */
  async delete(id: string, keepInTrash = false): Promise<Removal> {
    return await announce(invoke<Removal>('delete_highlight', { id, keepInTrash }));
  },

  /**
   * Get recent highlights for a session
   */
  async getRecentBySession(sessionId: string, limit: number = 1): Promise<Highlight[]> {
    const results = await invoke<Highlight[]>('get_recent_highlights_by_session', {
      sessionId,
      limit,
    });

    // Parse JSON fields for each highlight
    return results.map((h) => ({
      ...h,
      position_data: typeof h.position_data === 'string' ? JSON.parse(h.position_data) : h.position_data,
      metadata: h.metadata && typeof h.metadata === 'string' ? JSON.parse(h.metadata) : h.metadata,
    }));
  },

  /**
   * Link a highlight to a note
   */
  async linkToNote(highlightId: string, noteId: string): Promise<void> {
    await announce(invoke('link_highlight_to_note', { highlightId, noteId }));
  },

  /**
   * Unlink a highlight from a note
   */
  async unlinkFromNote(highlightId: string): Promise<void> {
    await announce(invoke('unlink_highlight_from_note', { highlightId }));
  },

  /**
   * Get all highlights linked to a note
   */
  async getByLinkedNote(noteId: string): Promise<Highlight[]> {
    const results = await invoke<Highlight[]>('get_highlights_by_linked_note', {
      noteId,
    });

    // Parse JSON fields for each highlight
    return results.map((h) => ({
      ...h,
      position_data: typeof h.position_data === 'string' ? JSON.parse(h.position_data) : h.position_data,
      metadata: h.metadata && typeof h.metadata === 'string' ? JSON.parse(h.metadata) : h.metadata,
    }));
  },

  async getById(highlightId: string): Promise<Highlight | null> {
    const h = await invoke<Highlight | null>('get_highlight', { highlightId });
    if (h && typeof h.position_data === 'string') h.position_data = JSON.parse(h.position_data);
    return h;
  },

  async getAnchor(highlightId: string): Promise<TextAnchor | null> {
    return await invoke<TextAnchor | null>('get_highlight_anchor', { highlightId });
  },

  async resolveDocumentAnchors(documentId: string): Promise<HighlightAnchorResolution[]> {
    return await invoke<HighlightAnchorResolution[]>('resolve_document_anchors', { documentId });
  },
};
