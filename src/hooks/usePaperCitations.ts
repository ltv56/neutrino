import { useEffect, useMemo, useState } from 'react';
import type { PaperCitations } from '@/lib/citations';
import type { PageCitation } from '@/lib/citations/citedAt';
import { citedHere, type CitedPaper } from '@/lib/citations/citedHere';
import { findInLibrary, toLibraryPaper, type PaperFacts } from '@/lib/citations/library';
import { log } from '@/lib/logger';
import { loadCitations, type CitingPdf } from '@/services/citations';
import { paperService } from '@/services/papers';
import { useCitingPapers } from './useCitingPapers';

const LIBRARY_EVENTS = ['papers-updated', 'document-deleted'];

function useLibraryPapers(): PaperFacts[] {
  const [papers, setPapers] = useState<PaperFacts[]>([]);
  useEffect(() => {
    let isStale = false;
    const load = (): void => {
      paperService.list().then(
        (list) => {
          if (!isStale) setPapers(list);
        },
        (error) => log.warn('[citations] Failed to list papers:', error)
      );
    };
    load();
    for (const name of LIBRARY_EVENTS) window.addEventListener(name, load);
    return () => {
      isStale = true;
      for (const name of LIBRARY_EVENTS) window.removeEventListener(name, load);
    };
  }, []);
  return papers;
}

export interface OpenPaperCitations {
  /** On the page, each with the paper in the library it stands for. */
  onPage: PageCitation[];
  /** The papers in the library that are cited anywhere. */
  papers: CitedPaper[];
}

/** What the open paper cites. `isDrawn`: the page is on screen. */
export function usePaperCitations(documentId: string, getPdf: () => CitingPdf | null, page: number, isDrawn: boolean): OpenPaperCitations {
  const [read, setRead] = useState<{ documentId: string; paper: PaperCitations } | null>(null);
  const papers = useLibraryPapers();

  useEffect(() => {
    const pdf = isDrawn ? getPdf() : null;
    if (!pdf) return;
    let isStale = false;
    loadCitations(documentId, pdf).then(
      (paper) => {
        if (!isStale) setRead({ documentId, paper });
      },
      (error) => log.warn('[citations] Failed to read the citations of a paper:', documentId, error)
    );
    return () => {
      isStale = true;
    };
  }, [documentId, getPdf, isDrawn]);

  const cited = read?.documentId === documentId ? read.paper : null;
  const matches = useMemo(() => {
    if (!cited) return [];
    const byId = new Map(papers.map((paper) => [paper.id, paper]));
    const library = papers.filter(({ id }) => id !== documentId).map(toLibraryPaper);
    return cited.references.map((reference) => byId.get(findInLibrary(reference, library)?.id ?? '') ?? null);
  }, [cited, papers, documentId]);

  const citing = useCitingPapers(documentId, cited);
  const cites = useMemo(() => (cited ? citedHere(cited, matches) : []), [cited, matches]);
  const onPage = useMemo(
    () =>
      (cited?.citations ?? []).flatMap((citation): PageCitation[] => {
        const reference = cited?.references[citation.reference];
        if (citation.page !== page || !reference) return [];
        return [
          {
            reference,
            boxes: citation.boxes,
            isLinked: citation.isLinked,
            paper: matches[citation.reference] ?? null,
            citing: citing[citation.reference] ?? [],
          },
        ];
      }),
    [cited, matches, citing, page]
  );
  return { onPage, papers: cites };
}
