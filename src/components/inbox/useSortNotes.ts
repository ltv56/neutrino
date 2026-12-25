import { useRef } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { useToast } from '@/contexts/ToastContext';
import { sessionOf, sortAll, withCopies } from '@/lib/inbox';
import { inboxService, type InboxItem } from '@/services/inbox';
import { moveNote } from '@/services/noteMove';
import { noteService } from '@/services/notes';
import { trashService } from '@/services/trash';

const TOAST_MS = 8000;

type Undo = () => Promise<void>;

interface Sorted {
  message: string;
  type?: ToastType;
}

interface SortNotes {
  keep: (notes: InboxItem[], onUndone?: () => void) => Promise<void>;
  move: (notes: InboxItem[], sessionId: string, onUndone?: () => void) => Promise<void>;
  remove: (notes: InboxItem[], onUndone?: () => void) => Promise<void>;
  undoLast: () => void;
}

const words = (...parts: (string | null)[]): string => parts.filter(Boolean).join(' ');

const copiesNote = (notes: InboxItem[]): string | null => {
  const count = notes.reduce((sum, { copies }) => sum + copies.length, 0);
  return count > 0 ? `· ${count} older ${count === 1 ? 'copy' : 'copies'} to Trash` : null;
};

const keepOne = async ({ id }: InboxItem): Promise<Undo> => {
  await inboxService.keep(id);
  return () => inboxService.putBack(id);
};

const trashOne = async (id: string): Promise<Undo> => {
  await noteService.delete(id);
  // closes its tab
  window.dispatchEvent(new CustomEvent('note-deleted', { detail: { noteId: id } }));
  return () => trashService.restore(id);
};

/** Keep, move or delete Inbox notes, each with a toast to undo it. */
export function useSortNotes(): SortNotes {
  const toast = useToast();
  const isBusy = useRef(false);
  const undos = useRef<Undo[]>([]);
  const dismissToast = useRef<() => void>(() => {});

  /** One at a time: a second key press would sort the same note again. */
  const run = async (failed: string, action: () => Promise<void>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    try {
      await action();
    } catch (err) {
      console.error(`${failed}:`, err);
      toast.error(`${failed}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      isBusy.current = false;
    }
  };

  /** `sortOne` sorts one note and gives back its undo. */
  const sort = (
    notes: InboxItem[],
    failed: string,
    describe: (what: string) => Sorted,
    sortOne: (item: InboxItem) => Promise<Undo>,
    onUndone?: () => void
  ): Promise<void> =>
    run(failed, async () => {
      const { count, undo } = await sortAll(notes, withCopies(sortOne, trashOne));
      const all = notes.length === 1 ? '' : `${notes.length} notes`;
      const { message, type = 'success' } = describe(count < notes.length ? `${count} of ${all}` : all);
      const takeBack = async (): Promise<void> => {
        if (!undos.current.includes(takeBack)) return;
        undos.current = undos.current.filter((other) => other !== takeBack);
        dismiss();
        await undo();
        onUndone?.();
      };
      undos.current.push(takeBack);
      // one toast is enough for a whole row of key presses
      dismissToast.current();
      const dismiss = toast.showToast(message, type, TOAST_MS, {
        label: 'Undo',
        onClick: () => void run('Could not undo', takeBack),
      });
      dismissToast.current = dismiss;
    });

  return {
    keep: (notes, onUndone) => {
      const session = sessionOf(notes);
      const describe = (what: string): Sorted => ({
        message: words('Kept', what, session && `in ${session}`, copiesNote(notes)),
      });
      return sort(notes, 'Could not keep the note', describe, keepOne, onUndone);
    },
    move: (notes, sessionId, onUndone) => {
      let to = '';
      const describe = (what: string): Sorted => ({ message: words('Moved', what, to && `to ${to}`, copiesNote(notes)) });
      const moveOne = async (item: InboxItem): Promise<Undo> => {
        // a stack can have notes that are there already
        if (item.session_id === sessionId) {
          to ||= item.session_title ?? '';
          return keepOne(item);
        }
        const { session, undo } = await moveNote(item.id, sessionId);
        to = session;
        return undo;
      };
      return sort(notes, 'Could not move the note', describe, moveOne, onUndone);
    },
    remove: (notes, onUndone) => {
      const describe = (what: string): Sorted => ({ message: words('Moved', what, 'to Trash'), type: 'trash' });
      return sort(notes, 'Could not delete the note', describe, ({ id }) => trashOne(id), onUndone);
    },
    undoLast: () => {
      const last = undos.current.at(-1);
      if (last) void run('Could not undo', last);
    },
  };
}
