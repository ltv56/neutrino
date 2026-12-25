import { useEffect, useMemo, useState } from 'react';
import type { PaperCitations } from '@/lib/citations';
import { citingEach, referenceKeys, type CitingPaper } from '@/lib/citations/sameWork';
import { log } from '@/lib/logger';
import { paperService } from '@/services/papers';

const EVENTS = ['references-updated', 'papers-updated', 'document-deleted'];

/** For each reference of the open paper, the other papers of the reader that cite it too. */
export function useCitingPapers(documentId: string, cited: PaperCitations | null): CitingPaper[][] {
  const keys = useMemo(() => cited?.references.map(({ text }) => referenceKeys(text)) ?? [], [cited]);
  const [found, setFound] = useState<{ keys: string[][]; papers: CitingPaper[][] } | null>(null);

  useEffect(() => {
    const all = keys.flat();
    if (all.length === 0) return;
    let isStale = false;
    const load = (): void => {
      paperService.citing(documentId, all).then(
        (papers) => {
          if (!isStale) setFound({ keys, papers: citingEach(keys, papers) });
        },
        (error) => log.warn('[citations] Failed to find the papers that cite the same work:', documentId, error)
      );
    };
    load();
    for (const name of EVENTS) window.addEventListener(name, load);
    return () => {
      isStale = true;
      for (const name of EVENTS) window.removeEventListener(name, load);
    };
  }, [documentId, keys]);

  return useMemo(() => (found?.keys === keys ? found.papers : []), [found, keys]);
}
