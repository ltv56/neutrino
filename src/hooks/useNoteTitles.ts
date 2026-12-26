import { useEffect, useState } from 'react';
import { noteService } from '@/services';

const EVENTS = ['note-updated', 'note-deleted', 'note-created'];

/** Titles by note id. A note that is gone, or not loaded yet, has none. */
export function useNoteTitles(ids: string[]): ReadonlyMap<string, string> {
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const key = [...new Set(ids)].sort().join(' ');
  useEffect(() => {
    const wanted = key ? key.split(' ') : [];
    let isStale = false;
    const load = async (noteIds: string[]): Promise<void> => {
      const found = await Promise.all(noteIds.map((id) => noteService.getById(id).catch(() => null)));
      if (isStale) return;
      setTitles((prev) => {
        const next = new Map(prev);
        noteIds.forEach((id, i) => {
          const note = found[i];
          if (note) next.set(id, note.title.trim() || 'Untitled');
          else next.delete(id);
        });
        return next;
      });
    };
    const reload = (e: Event): void => {
      const noteId = (e as CustomEvent<{ noteId?: string } | null>).detail?.noteId;
      if (noteId && wanted.includes(noteId)) void load([noteId]);
    };
    void load(wanted);
    EVENTS.forEach((name) => window.addEventListener(name, reload));
    return () => {
      isStale = true;
      EVENTS.forEach((name) => window.removeEventListener(name, reload));
    };
  }, [key]);
  return titles;
}
