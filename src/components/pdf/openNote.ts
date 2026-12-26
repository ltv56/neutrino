/** Opens a note in the other pane. */
export function openNoteBeside(noteId: string, title: string): void {
  window.dispatchEvent(new CustomEvent('open-note-split-view', { detail: { noteId, title } }));
}
