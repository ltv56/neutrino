import { invoke } from '@tauri-apps/api/core';
import type { PaperFacts } from '@/lib/citations/library';

export const paperService = {
  async list(): Promise<PaperFacts[]> {
    return await invoke<PaperFacts[]>('list_papers');
  },

  async setTitle(documentId: string, title: string): Promise<void> {
    await invoke('set_paper_title', { documentId, title });
  },
};
