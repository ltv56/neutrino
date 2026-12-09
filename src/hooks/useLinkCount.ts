import { useEffect, useState } from 'react';
import { highlightService, noteLinkService } from '@/services';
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
        if (entityType === 'document') {
          const links = await noteLinkService.getDocumentBacklinks(entityId);
          if (!stale) setCount(links.outgoing.length + links.incoming.length);
          return;
        }
        // The Links panel also lists highlights linked to the note, so count them too
        const [links, highlights] = await Promise.all([
          noteLinkService.getBacklinks(entityId),
          highlightService.getByLinkedNote(entityId),
        ]);
        if (!stale) setCount(links.outgoing.length + links.incoming.length + highlights.length);
      } catch (err) {
        log.debug('[useLinkCount] Failed to load links:', err);
      }
    };
    load();
    // Any note's save or highlight link change can change the count.
    window.addEventListener('links-updated', load);
    return () => {
      stale = true;
      window.removeEventListener('links-updated', load);
    };
  }, [entityId, entityType]);

  return count;
}
