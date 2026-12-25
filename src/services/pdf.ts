import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type { PDFMetadata } from '@/types';

export interface SavedFileInfo {
  path: string;
  size: number;
}

/**
 * PDF Service - File System Layer
 * Handles physical file operations and PDF processing only.
 * Does NOT interact with database.
 */
export const pdfService = {
  /**
   * Save file bytes to app storage
   */
  async saveFile(fileName: string, fileData: number[]): Promise<SavedFileInfo> {
    return await invoke('pdf_save_file', { fileName, fileData });
  },

  /**
   * Import file from source path to app storage
   */
  async importFromPath(sourcePath: string): Promise<SavedFileInfo> {
    return await invoke('pdf_import_from_path', { sourcePath });
  },

  /**
   * Where this instance serves the file of a document. Holds a secret: do not log it.
   */
  async getFileUrl(documentId: string): Promise<string> {
    return `${await invoke<string>('get_pdf_server_address')}/documents/${documentId}`;
  },

  /**
   * Extract metadata from PDF file
   */
  async extractMetadata(filePath: string): Promise<PDFMetadata> {
    return await invoke('pdf_extract_metadata', { filePath });
  },

  /**
   * Open file picker dialog
   */
  async openFilePicker(multiple: boolean = false): Promise<string | string[] | null> {
    return await open({
      multiple,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
  },
};
