import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { resolveDestination, type Spot } from '@/lib/pdfLinks';
import { readOutline, type OutlineEntry } from '@/lib/pdfOutline';
import { log } from '@/lib/logger';

export interface PdfOutline {
  /** Empty when the PDF has no outline. */
  entries: OutlineEntry[];
  /** Where every entry leads, null for a broken one. Looked up once, on first use: a book has hundreds. */
  locate: () => Promise<(Spot | null)[]>;
}

/** `isDrawn`: the first page is on screen, so reading the outline no longer delays it. */
export function usePdfOutline(getPdf: () => PDFDocumentProxy | null, isDrawn: boolean): PdfOutline {
  const [entries, setEntries] = useState<OutlineEntry[]>([]);
  const spotsRef = useRef<Promise<(Spot | null)[]> | null>(null);

  useEffect(() => {
    const pdf = getPdf();
    if (!isDrawn || !pdf) return;
    let isStale = false;
    pdf.getOutline().then(
      (nodes) => {
        if (isStale) return;
        spotsRef.current = null;
        setEntries(readOutline(nodes));
      },
      (err) => log.error('Failed to read the outline of a PDF:', err)
    );
    return () => {
      isStale = true;
    };
  }, [getPdf, isDrawn]);

  const locate = useCallback((): Promise<(Spot | null)[]> => {
    const pdf = getPdf();
    if (!pdf) return Promise.resolve([]);
    spotsRef.current ??= Promise.all(entries.map((entry) => resolveDestination(pdf, entry.dest)));
    return spotsRef.current;
  }, [getPdf, entries]);

  return { entries, locate };
}
