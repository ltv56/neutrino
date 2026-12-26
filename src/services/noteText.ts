import { noteLinkService } from './noteLink';
import { noteService } from './notes';

/**
 * Saves the text of a note from outside an open editor, and keeps its links and the editors that show it in step.
 * `instanceId`: the editor the text comes from, which does not need to hear about it.
 */
export async function saveNoteText(noteId: string, title: string, content: string, instanceId?: string): Promise<void> {
  await noteService.update(noteId, title, content);
  window.dispatchEvent(new CustomEvent('note-updated', { detail: { noteId, title, content, instanceId } }));
  // the text is saved by now, so failed links must not report it as lost
  await noteLinkService
    .syncLinks(noteId, noteLinkService.parseLinks(content))
    .catch((err) => console.error('Failed to sync note links:', err));
}
