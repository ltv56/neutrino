import { useCallback, useEffect, useRef, useState } from 'react';
import { useSessionsContext } from '@/hooks';
import { INBOX_CHANGED, inboxService, type InboxItem } from '@/services/inbox';

const EVENTS = [INBOX_CHANGED, 'note-created', 'note-deleted', 'note-updated'];

interface InboxItems {
  items: InboxItem[] | null;
  error: string | null;
}

export function useInboxItems(): InboxItems {
  const [state, setState] = useState<InboxItems>({ items: null, error: null });
  // the list shows session names, and deleting a session moves its notes
  const { sessions } = useSessionsContext();

  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const items = await inboxService.list();
      // An older answer would bring sorted notes back.
      if (request === latest.current) setState({ items, error: null });
    } catch (err) {
      console.error('Failed to load inbox:', err);
      if (request !== latest.current) return;
      setState((prev) => ({ ...prev, error: err instanceof Error ? err.message : String(err) }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, sessions]);

  useEffect(() => {
    EVENTS.forEach((name) => window.addEventListener(name, load));
    return () => EVENTS.forEach((name) => window.removeEventListener(name, load));
  }, [load]);

  return state;
}
