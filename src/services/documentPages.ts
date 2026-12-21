import { invoke } from '@tauri-apps/api/core';
import type { ExtractedPageText } from '@/lib/pdfTextExtraction';

export type PageText = ExtractedPageText;

// Field names match Rust PageHit (snake_case)
export interface PageHit {
  document_id: string;
  document_title: string;
  page_number: number;
  snippet: string;
}

export interface PageSearchScope {
  pathFilter?: string;
  pathNegate?: boolean;
  typeFilter?: string;
  typeNegate?: boolean;
  inFilter?: string;
  inNegate?: boolean;
  currentSessionId?: string;
}

export const documentPageService = {
  async savePages(documentId: string, pages: PageText[]): Promise<void> {
    await invoke('save_document_pages', { documentId, pages });
  },

  async getPage(documentId: string, pageNumber: number): Promise<PageText | null> {
    return await invoke<PageText | null>('get_document_page', { documentId, pageNumber });
  },

  async search(query: string, limit?: number, scope: PageSearchScope = {}): Promise<PageHit[]> {
    return await invoke<PageHit[]>('search_document_pages', { query, limit, ...scope });
  },
};
