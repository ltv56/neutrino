import { invoke } from '@tauri-apps/api/core';

export interface ImportReport {
  new_sessions: number;
  new_papers: number;
  new_notes: number;
  new_highlights: number;
  same: number;
  /** Titles of the notes. */
  different_notes: string[];
  /** The paper of each highlight. */
  different_highlights: string[];
  in_trash: number;
  /** Papers whose PDF is neither in the library nor in the folder. */
  missing_papers: string[];
  /** Highlights of papers that are left out. */
  waiting_highlights: number;
}

export interface ImportPreview {
  name: string;
  exported_at: string;
  report: ImportReport;
}

export type OnDifferent = 'keep' | 'both' | 'replace';

export const importService = {
  /** Asks for a folder. False when that is cancelled. */
  async pick(): Promise<boolean> {
    return invoke<boolean>('pick_export');
  },

  /** Reads what importing the folder picked last would do. */
  async preview(): Promise<ImportPreview> {
    return invoke<ImportPreview>('preview_picked_export');
  },

  /** Imports the folder picked last. */
  async run(onDifferent: OnDifferent): Promise<ImportReport> {
    return invoke<ImportReport>('import_picked_export', { onDifferent });
  },
};
