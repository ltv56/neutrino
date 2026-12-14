import { useEffect } from 'react';
import { takePendingPulse } from '@/lib/pendingPulse';

/** Jumps to a page (and optionally flashes a highlight) when a link targets this document. */
export function usePdfJumpEvents(
  documentId: string | undefined,
  goToPage: (page: number) => void,
  onPulseHighlight?: (highlightId: string) => void
): void {
  // A viewer mounted by the link itself missed the jump event
  useEffect(() => {
    if (!documentId) return;
    const pending = takePendingPulse(documentId);
    if (pending) onPulseHighlight?.(pending);
  }, [documentId, onPulseHighlight]);

  // Listen for direct page jumps (e.g. [[doc#p12@hl_id]] when this PDF tab is already open)
  useEffect(() => {
    const handleJumpToPage = (
      e: CustomEvent<{ documentId: string; page: number; highlightId?: string | null }>
    ) => {
      if (e.detail.documentId === documentId && e.detail.page >= 1) {
        goToPage(e.detail.page);
        if (e.detail.highlightId) {
          takePendingPulse(e.detail.documentId);
          onPulseHighlight?.(e.detail.highlightId);
        }
      }
    };
    window.addEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
    return () => window.removeEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
  }, [documentId, goToPage, onPulseHighlight]);

  // Listen for jump-to-highlight events from LinksPanel
  useEffect(() => {
    const handleJumpToHighlight = (
      e: CustomEvent<{ documentId: string; pageNumber: number; highlightId?: string | null }>
    ) => {
      const { documentId: targetDocId, pageNumber, highlightId } = e.detail;

      if (targetDocId === documentId) {
        goToPage(pageNumber);
        if (highlightId) {
          onPulseHighlight?.(highlightId);
        }
      }
    };

    window.addEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);

    return () => {
      window.removeEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);
    };
  }, [documentId, goToPage, onPulseHighlight]);
}
