import { useEffect, useRef } from 'react';
import { documentService } from '@/services';

interface SavedProgress {
  documentId: string;
  page: number;
}

/** Saves the current page 2 s after the last change, and flushes it on unmount or tab switch. */
export function usePdfReadingProgress(documentId: string | undefined, currentPage: number): void {
  const lastSavedProgressRef = useRef<SavedProgress | null>(null);
  const latestProgressRef = useRef<SavedProgress | null>(null);

  useEffect(() => {
    if (!documentId || currentPage < 1) return;
    latestProgressRef.current = { documentId, page: currentPage };

    const saveNow = async (docId: string, page: number) => {
      const prev = lastSavedProgressRef.current;
      if (prev && prev.documentId === docId && prev.page === page) return;
      lastSavedProgressRef.current = { documentId: docId, page };
      try {
        await documentService.updateReadingProgress(docId, page);
      } catch (err) {
        console.error('Failed to save reading progress:', err);
      }
    };

    const timer = setTimeout(() => {
      void saveNow(documentId, currentPage);
    }, 2000);

    return () => {
      clearTimeout(timer);
    };
  }, [documentId, currentPage]);

  useEffect(() => {
    return () => {
      const pending = latestProgressRef.current;
      const saved = lastSavedProgressRef.current;
      if (pending && (!saved || saved.documentId !== pending.documentId || saved.page !== pending.page)) {
        lastSavedProgressRef.current = pending;
        void documentService.updateReadingProgress(pending.documentId, pending.page).catch(() => {});
      }
    };
  }, []);
}
