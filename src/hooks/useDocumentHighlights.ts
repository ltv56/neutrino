import { useEffect, useState } from 'react';
import { log } from '@/lib/logger';
import { highlightService } from '@/services';
import { HIGHLIGHTS_SAVED } from '@/services/highlights';
import type { Highlight } from '@/types';

const NONE: Highlight[] = [];

/** The highlights of every page, kept up to date with what any pane changes. */
export function useDocumentHighlights(documentId: string): Highlight[] {
  const [loaded, setLoaded] = useState<{ id: string; highlights: Highlight[] } | null>(null);
  useEffect(() => {
    let latest = 0;
    const load = (): void => {
      const run = ++latest;
      highlightService.getByDocument(documentId).then(
        (highlights) => {
          if (run === latest) setLoaded({ id: documentId, highlights });
        },
        (error) => log.warn('[highlights] Failed to load the highlights of a document:', documentId, error)
      );
    };
    // one came back from the Trash
    const reload = (e: Event): void => {
      if ((e as CustomEvent<{ documentId: string }>).detail.documentId === documentId) load();
    };
    load();
    window.addEventListener(HIGHLIGHTS_SAVED, load);
    window.addEventListener('highlights-changed', reload);
    return () => {
      latest = -1;
      window.removeEventListener(HIGHLIGHTS_SAVED, load);
      window.removeEventListener('highlights-changed', reload);
    };
  }, [documentId]);
  return loaded?.id === documentId ? loaded.highlights : NONE;
}
