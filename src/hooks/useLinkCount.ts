import { useEffect, useState } from 'react';
import { noteLinkService } from '@/services';
import { log } from '@/lib/logger';

export function useLinkCount(noteId: string | undefined): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!noteId) {
      setCount(0);
      return;
    }
    let stale = false;
    const load = async (): Promise<void> => {
      try {
        const links = await noteLinkService.getBacklinks(noteId);
        if (!stale) setCount(links.outgoing.length + links.incoming.length);
      } catch (err) {
        log.debug('[useLinkCount] Failed to load links:', err);
      }
    };
    load();
    // Any note's save can add or remove an incoming link.
    window.addEventListener('links-updated', load);
    return () => {
      stale = true;
      window.removeEventListener('links-updated', load);
    };
  }, [noteId]);

  return count;
}
