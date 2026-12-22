import { useCallback, useEffect, useRef, useState } from 'react';
import { trashService, TRASH_CHANGED, type TrashItem } from '@/services/trash';

const EVENTS = [TRASH_CHANGED, 'note-deleted', 'note-created', 'session:documents-changed', 'vault:reload-documents'];

interface TrashItems {
  items: TrashItem[] | null;
  keepDays: number | null;
  error: string | null;
}

export function useTrashItems(): TrashItems {
  const [state, setState] = useState<TrashItems>({ items: null, keepDays: null, error: null });

  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [items, config] = await Promise.all([trashService.list(), trashService.getSettings()]);
      // An older answer would bring deleted rows back.
      if (request !== latest.current) return;
      setState({ items, keepDays: config.auto_empty_days, error: null });
    } catch (err) {
      console.error('Failed to load trash:', err);
      if (request !== latest.current) return;
      setState((prev) => ({ ...prev, error: err instanceof Error ? err.message : String(err) }));
    }
  }, []);

  useEffect(() => {
    void load();
    EVENTS.forEach((name) => window.addEventListener(name, load));
    return () => EVENTS.forEach((name) => window.removeEventListener(name, load));
  }, [load]);

  return state;
}
