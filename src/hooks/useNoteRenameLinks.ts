import { useCallback, useRef } from 'react';
import { moveLinks } from '@/services/noteTitles';
import { useToast } from '@/contexts/ToastContext';

/** Moves [[links]] in other notes of the same session to a renamed note's new title, with an Undo toast. */
export function useNoteRenameLinks() {
  const toast = useToast();

  // Title that links in other notes point to; it moves only when a rename is committed (blur/Enter).
  const committedTitleRef = useRef('');
  const noteSessionIdRef = useRef<string | null>(null);
  // Title a blur/Enter committed before its save landed; an older in-flight save must not consume it.
  const pendingRenameTitleRef = useRef<string | null>(null);

  const rewriteLinksForRename = useCallback(async (noteId: string, newTitle: string) => {
    const oldTitle = committedTitleRef.current;
    committedTitleRef.current = newTitle;
    if (!oldTitle.trim() || oldTitle === newTitle) return;
    const noteSession = noteSessionIdRef.current;
    try {
      const changed = await moveLinks(noteSession, noteId, oldTitle, newTitle);
      if (changed.length === 0) return;
      toast.success(`Updated links in ${changed.length} ${changed.length === 1 ? 'note' : 'notes'}`, 6000, {
        label: 'Undo',
        onClick: () => {
          moveLinks(noteSession, noteId, newTitle, oldTitle, changed).catch((undoErr) => {
            console.error('[NoteRename] Failed to undo link rename:', undoErr);
            toast.error('Failed to undo link updates');
          });
        },
      });
    } catch (renameErr) {
      console.error('[NoteRename] Failed to update wikilinks after rename:', renameErr);
    }
  }, [toast]);

  return { committedTitleRef, noteSessionIdRef, pendingRenameTitleRef, rewriteLinksForRename };
}
