import { invoke } from '@tauri-apps/api/core';

export interface TrashItem {
  id: string;
  title: string;
  deleted_at: string;
  session_title: string | null;
}

export interface TrashConfig {
  auto_empty_days: number | null;
}

/** Tells the list and the sidebar count that the trash is different now. */
export const TRASH_CHANGED = 'trash-changed';

const changed = (): void => {
  window.dispatchEvent(new Event(TRASH_CHANGED));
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

  async deleteForever(noteId: string): Promise<void> {
    try {
      await invoke('delete_trashed_note', { noteId });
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
