import { useCallback, useEffect, useState } from 'react';
import { log } from '@/lib/logger';
import { highlightService } from '@/services';
import { HIGHLIGHTS_SAVED } from '@/services/highlights';
import type { Highlight } from '@/types';

const NONE: Highlight[] = [];

export interface DocumentHighlights {
  /** In reading order. */
  highlights: Highlight[];
  isLoaded: boolean;
  /** The last try failed; what was loaded before stays. */
  hasFailed: boolean;
  reload: () => void;
}

/** The highlights of every page, kept up to date with what any pane changes. */
export function useDocumentHighlights(documentId: string): DocumentHighlights {
  const [loaded, setLoaded] = useState<{ id: string; highlights: Highlight[] } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let latest = 0;
    const load = (): void => {
      const run = ++latest;
      highlightService.getByDocument(documentId).then(
        (highlights) => {
          if (run !== latest) return;
          setLoaded({ id: documentId, highlights });
          setFailedId(null);
        },
        (error) => {
          log.warn('[highlights] Failed to load the highlights of a document:', documentId, error);
          if (run === latest) setFailedId(documentId);
        }
      );
    };
    // one came back from the Trash
    const onChange = (e: Event): void => {
      if ((e as CustomEvent<{ documentId: string }>).detail.documentId === documentId) load();
    };
    load();
    window.addEventListener(HIGHLIGHTS_SAVED, load);
    window.addEventListener('highlights-changed', onChange);
    return () => {
      latest = -1;
      window.removeEventListener(HIGHLIGHTS_SAVED, load);
      window.removeEventListener('highlights-changed', onChange);
    };
  }, [documentId, tries]);
  const reload = useCallback(() => setTries((n) => n + 1), []);
  const isLoaded = loaded?.id === documentId;
  return { highlights: isLoaded ? loaded.highlights : NONE, isLoaded, hasFailed: failedId === documentId, reload };
}
