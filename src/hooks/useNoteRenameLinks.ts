import { useCallback, useRef } from 'react';
import { noteService, noteLinkService } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { planRenameRewrites, type RenameRewrite } from '@/lib/wikilinkRename';

/** Moves [[links]] in other notes of the same session to a renamed note's new title, with an Undo toast. */
export function useNoteRenameLinks() {
  const toast = useToast();

  // Title that links in other notes point to; it moves only when a rename is committed (blur/Enter).
  const committedTitleRef = useRef('');
  const noteSessionIdRef = useRef<string | null>(null);
  // Title a blur/Enter committed before its save landed; an older in-flight save must not consume it.
  const pendingRenameTitleRef = useRef<string | null>(null);

  const applyLinkRewrites = useCallback(async (items: RenameRewrite[], sourceNoteId: string) => {
    for (const item of items) {
      await noteService.update(item.id, item.title, item.newContent);
      await noteLinkService.syncLinks(item.id, noteLinkService.parseLinks(item.newContent));
      window.dispatchEvent(new CustomEvent('note-updated', {
        detail: { noteId: item.id, title: item.title, content: item.newContent }
      }));
    }
    window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId: sourceNoteId } }));
  }, []);

  const rewriteLinksForRename = useCallback(async (noteId: string, newTitle: string) => {
    const oldTitle = committedTitleRef.current;
    committedTitleRef.current = newTitle;
    if (!oldTitle.trim() || oldTitle === newTitle) return;
    const noteSession = noteSessionIdRef.current;
    try {
      // The renamed note itself is skipped: its text is being edited here.
      const others = (await noteService.getAll(noteSession)).filter((n) => n.id !== noteId);
      const plan = planRenameRewrites(others, noteSession, oldTitle, newTitle);
      if (plan.length === 0) return;
      await applyLinkRewrites(plan, noteId);
      const count = plan.length;
      toast.success(`Updated links in ${count} ${count === 1 ? 'note' : 'notes'}`, 6000, {
        label: 'Undo',
        onClick: async () => {
          try {
            // Reverse on the latest text so edits made since the rename are kept.
            const touched = new Set(plan.map((p) => p.id));
            const latest = (await noteService.getAll(noteSession)).filter((n) => touched.has(n.id));
            await applyLinkRewrites(planRenameRewrites(latest, noteSession, newTitle, oldTitle), noteId);
          } catch (undoErr) {
            console.error('[NoteRename] Failed to undo link rename:', undoErr);
            toast.error('Failed to undo link updates');
          }
        },
      });
    } catch (renameErr) {
      console.error('[NoteRename] Failed to update wikilinks after rename:', renameErr);
    }
  }, [applyLinkRewrites, toast]);

  return { committedTitleRef, noteSessionIdRef, pendingRenameTitleRef, rewriteLinksForRename };
}
