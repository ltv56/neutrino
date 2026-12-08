import { useEffect, useState } from 'react';
import { noteLinkService } from '@/services';
import { log } from '@/lib/logger';

export function useLinkCount(
  entityId: string | undefined,
  entityType: 'note' | 'document' = 'note'
): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!entityId) {
      setCount(0);
      return;
    }
    let stale = false;
    const load = async (): Promise<void> => {
      try {
        const links =
          entityType === 'document'
            ? await noteLinkService.getDocumentBacklinks(entityId)
            : await noteLinkService.getBacklinks(entityId);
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
  }, [entityId, entityType]);

  return count;
}
