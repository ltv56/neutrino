import { useCallback, useEffect, useState } from 'react';
import { paperNoteId, withPaperNote } from '@/lib/paperNote';
import { noteService } from '@/services';

const STORAGE_KEY = 'neutrino.paperNotes';

export interface PaperNote {
  /** Undefined while it is looked up, null when the paper has none. */
  id: string | null | undefined;
  open: (noteId: string) => void;
  /** Takes the note only if the paper has none, or has `insteadOf`. True when it did. */
  adopt: (noteId: string, insteadOf?: string) => boolean;
}

const saved = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const keep = (documentId: string, noteId: string | null): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, withPaperNote(saved(), documentId, noteId));
  } catch {
    // storage is only a convenience
  }
};

/** The note last used with a paper: opened in its side panel, or given its first quote. */
export function usePaperNote(documentId: string): PaperNote {
  const [id, setId] = useState<PaperNote['id']>();

  useEffect(() => {
    const kept = paperNoteId(saved(), documentId);
    setId(kept ? undefined : null);
    if (!kept) return;
    let isStale = false;
    const found = (exists: boolean): void => {
      // one opened meanwhile stays
      if (!isStale) setId((now) => (now === undefined ? (exists ? kept : null) : now));
    };
    noteService
      .getById(kept)
      .then((note) => {
        if (!note && paperNoteId(saved(), documentId) === kept) keep(documentId, null);
        found(note !== null);
      })
      .catch((err) => {
        console.error('Failed to look up the note of a paper:', err);
        found(false);
      });
    return () => {
      isStale = true;
    };
  }, [documentId]);

  useEffect(() => {
    const onDeleted = (e: Event): void => {
      const { noteId } = (e as CustomEvent<{ noteId: string }>).detail;
      if (paperNoteId(saved(), documentId) === noteId) keep(documentId, null);
      setId((now) => (now === noteId ? null : now));
    };
    window.addEventListener('note-deleted', onDeleted);
    return () => window.removeEventListener('note-deleted', onDeleted);
  }, [documentId]);

  const open = useCallback(
    (noteId: string) => {
      keep(documentId, noteId);
      setId(noteId);
    },
    [documentId]
  );
  const adopt = useCallback(
    (noteId: string, insteadOf?: string) => {
      const kept = paperNoteId(saved(), documentId);
      if (kept !== null && kept !== insteadOf) return false;
      open(noteId);
      return true;
    },
    [documentId, open]
  );
  return { id, open, adopt };
}
