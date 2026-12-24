import { planRenameRewrites } from '@/lib/wikilinkRename';
import { noteLinkService } from './noteLink';
import { noteService } from './notes';

/**
 * Points the [[links]] in the other notes of a session to the new title of a note.
 * Gives back the notes it changed; pass them as `only` to undo it on their latest text.
 */
export async function moveLinks(
  sessionId: string | null,
  noteId: string,
  oldTitle: string,
  newTitle: string,
  only?: string[]
): Promise<string[]> {
  // the note itself is skipped: its text may be edited right now
  const others = (await noteService.getAll(sessionId)).filter(({ id }) => id !== noteId && (!only || only.includes(id)));
  const plan = planRenameRewrites(others, sessionId, oldTitle, newTitle);
  if (plan.length === 0) return [];
  for (const { id, title, newContent } of plan) {
    await noteService.update(id, title, newContent);
    await noteLinkService.syncLinks(id, noteLinkService.parseLinks(newContent));
    window.dispatchEvent(new CustomEvent('note-updated', { detail: { noteId: id, title, content: newContent } }));
  }
  window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));
  return plan.map(({ id }) => id);
}
