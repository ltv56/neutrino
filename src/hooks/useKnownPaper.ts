import { useEffect, useState } from 'react';
import { log } from '@/lib/logger';
import { documentService, highlightService, noteLinkService } from '@/services';
import type { Highlight } from '@/types';

/** What the reader has done with a paper in the library. */
export interface KnownPaper {
  /** The name in the library, which is what a tab shows. */
  name: string;
  readTo: number;
  highlights: Highlight[];
  notes: { id: string; title: string }[];
}

const HIGHLIGHT_EVENTS = ['highlight-created', 'highlights-changed'];

async function loadPaper(id: string): Promise<KnownPaper> {
  const [document, highlights, links] = await Promise.all([
    documentService.getById(id),
    highlightService.getByDocument(id),
    noteLinkService.getDocumentBacklinks(id),
  ]);
  const notes = new Map(links.incoming.map(({ link, source_title }) => [link.source_note_id, source_title]));
  return {
    name: document.title,
    readTo: document.reading_progress,
    highlights,
    notes: [...notes].map(([noteId, title]) => ({ id: noteId, title })),
  };
}

/** Null until loaded. Kept up to date, as the paper may be read in the other pane. */
export function useKnownPaper(id: string): KnownPaper | null {
  const [known, setKnown] = useState<{ id: string; paper: KnownPaper } | null>(null);
  useEffect(() => {
    let isStale = false;
    const load = (): void => {
      loadPaper(id).then(
        (paper) => {
          if (!isStale) setKnown({ id, paper });
        },
        (error) => log.warn('[citations] Failed to load a cited paper:', id, error)
      );
    };
    load();
    for (const name of HIGHLIGHT_EVENTS) window.addEventListener(name, load);
    return () => {
      isStale = true;
      for (const name of HIGHLIGHT_EVENTS) window.removeEventListener(name, load);
    };
  }, [id]);
  return known?.id === id ? known.paper : null;
}
