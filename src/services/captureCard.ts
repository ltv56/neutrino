import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type CaptureNotice =
  | { kind: 'saved'; noteId: string; session: string; words: number }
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
