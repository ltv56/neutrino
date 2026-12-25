import { invoke } from '@tauri-apps/api/core';
import type { PaperFacts } from '@/lib/citations/library';
import type { CitingPaper } from '@/lib/citations/sameWork';

export const paperService = {
  async list(): Promise<PaperFacts[]> {
    return await invoke<PaperFacts[]>('list_papers');
  },

  async setTitle(documentId: string, title: string): Promise<void> {
    await invoke('set_paper_title', { documentId, title });
  },

  async saveReferences(documentId: string, references: { text: string; keys: string[] }[]): Promise<void> {
    await invoke('save_paper_references', { documentId, references });
  },

  /** The papers, other than this one, that cite a work known by one of the keys. */
  async citing(documentId: string, keys: string[]): Promise<(CitingPaper & { key: string })[]> {
    return await invoke('find_citing_papers', { documentId, keys });
  },
};
