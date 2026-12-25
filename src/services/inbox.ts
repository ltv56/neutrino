import { invoke } from '@tauri-apps/api/core';

/** A quick-saved note the user has not decided about yet. */
export interface InboxItem {
  id: string;
  title: string;
  note_type: 'capture' | 'quick-capture';
  /** The start of the passage as plain text, or of a quick note as Markdown. */
  text: string;
  source: string | null;
  session_id: string | null;
  session_title: string | null;
  saved_at: string;
  /** Ids of older notes with the very same passage. They are not items of their own. */
  copies: string[];
}

/** Tells the list and the sidebar count that the Inbox is different now. */
export const INBOX_CHANGED = 'inbox-changed';

const changed = (): void => {
  window.dispatchEvent(new Event(INBOX_CHANGED));
};

export const inboxService = {
  list(): Promise<InboxItem[]> {
    return invoke<InboxItem[]>('get_inbox');
  },

  /** The note stays where it is and leaves the Inbox. */
  async keep(noteId: string): Promise<void> {
    await invoke('keep_note', { noteId }).finally(changed);
  },

  async putBack(noteId: string): Promise<void> {
    await invoke('return_note_to_inbox', { noteId }).finally(changed);
  },
};
