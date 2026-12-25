import { invoke } from '@tauri-apps/api/core';
import type { ExportFile } from '@/lib/exportBundle';

export interface Exported {
  path: string;
  /** PDFs that are no longer on disk. */
  missing_pdfs: number;
}

export interface ExportScope {
  /** Without one, the whole library. */
  sessionId?: string;
  notes: boolean;
  highlights: boolean;
}

export const exportService = {
  /** Asks where to save. Null when that is cancelled. */
  async write(name: string, files: ExportFile[], documentIds: string[], scope: ExportScope): Promise<Exported | null> {
    return invoke<Exported | null>('export_bundle', { name, files, documentIds, scope });
  },

  async openLast(): Promise<void> {
    await invoke('open_last_export');
  },

  async sizeOfPdfs(documentIds: string[]): Promise<number> {
    return invoke<number>('get_documents_size', { documentIds });
  },
};
