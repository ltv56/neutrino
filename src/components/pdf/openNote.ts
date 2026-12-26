import type { Pane } from '@/lib/pdfViews';

/** Opens a note in the pane beside `pane`. */
export function openNoteBeside(noteId: string, title: string, pane: Pane): void {
  window.dispatchEvent(new CustomEvent('open-note-split-view', { detail: { noteId, title, from: pane } }));
}
