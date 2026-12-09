import { useEffect } from 'react';

/** Jumps to a page when a link or highlight elsewhere in the app targets this document. */
export function usePdfJumpEvents(documentId: string | undefined, goToPage: (page: number) => void): void {
  // Listen for direct page jumps (e.g. [[doc#12]] when this PDF tab is already open)
  useEffect(() => {
    const handleJumpToPage = (e: CustomEvent<{ documentId: string; page: number }>) => {
      if (e.detail.documentId === documentId && e.detail.page >= 1) {
        goToPage(e.detail.page);
      }
    };
    window.addEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
    return () => window.removeEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
  }, [documentId, goToPage]);

  // Listen for jump-to-highlight events from LinksPanel
  useEffect(() => {
    const handleJumpToHighlight = (e: CustomEvent) => {
      const { documentId: targetDocId, pageNumber } = e.detail;

      // Only handle if this is the target document
      if (targetDocId === documentId) {
        goToPage(pageNumber);
      }
    };

    window.addEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);

    return () => {
      window.removeEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);
    };
  }, [documentId, goToPage]);
}
