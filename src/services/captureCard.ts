import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface SavedCapture {
  kind: 'saved';
  noteId: string;
  sessionId: string;
  session: string;
  words: number;
  thought: string;
  /** The shortcut was pressed again: open the card and let the user type. */
  open: boolean;
}

export type CaptureNotice =
  | SavedCapture
  | { kind: 'info'; message: string }
  | { kind: 'failed' };

export const captureCardService = {
  async current(): Promise<CaptureNotice | null> {
    return await invoke('get_capture_notice');
  },

  async onNotice(handler: (notice: CaptureNotice) => void): Promise<UnlistenFn> {
    return await listen<CaptureNotice>('capture-notice', (event) => handler(event.payload));
  },

  /** The user went to another window than the one the card is shown over. */
  async onLeft(handler: () => void): Promise<UnlistenFn> {
    return await listen('capture-left', () => handler());
  },

  /** Shows the card next to the captured text; the size is in CSS pixels. */
  async place(width: number, height: number): Promise<void> {
    await invoke('place_capture_card', { width, height });
  },

  async hide(): Promise<void> {
    await invoke('hide_capture_card');
  },

  /** Takes the keyboard from the app being read, until the thought is saved or the card hides. False when refused. */
  async focus(): Promise<boolean> {
    return await invoke('focus_capture_card');
  },

  async setThought(noteId: string, thought: string): Promise<void> {
    await invoke('set_capture_thought', { noteId, thought });
  },

  async sessions(): Promise<{ id: string; title: string }[]> {
    return await invoke('get_research_sessions');
  },

  /** Gives back the title of the new session, and the note the passage is in now. */
  async move(noteId: string, sessionId: string): Promise<{ noteId: string; session: string }> {
    return await invoke('move_capture', { noteId, sessionId });
  },

  async undo(noteId: string): Promise<void> {
    await invoke('undo_capture', { noteId });
  },

  async retry(): Promise<CaptureNotice> {
    return await invoke('retry_capture');
  },

  async copyText(): Promise<void> {
    await invoke('copy_unsaved_capture');
  },
};
