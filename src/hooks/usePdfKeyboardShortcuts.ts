import { useEffect, type RefObject } from 'react';
import { isEditableEventTarget } from '@/lib/pdfShortcuts';

interface PdfShortcutActions {
  isFocused: boolean;
  containerRef: RefObject<HTMLElement | null>;
  goToPreviousPage: () => void;
  goToNextPage: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitToPage: () => void;
}

export function usePdfKeyboardShortcuts({
  isFocused,
  containerRef,
  goToPreviousPage,
  goToNextPage,
  zoomIn,
  zoomOut,
  fitToPage,
}: PdfShortcutActions): void {
  // Only in the focused pane, and when focus is not in an input, editor or modal
  useEffect(() => {
    if (!isFocused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (isEditableEventTarget(target)) return;
      if (window.document.querySelector('[role="dialog"], .command-palette-content, [role="menu"]')) {
        return;
      }
      const container = containerRef.current;
      if (
        target &&
        target !== window.document.body &&
        target !== window.document.documentElement &&
        container &&
        !container.contains(target)
      ) {
        return;
      }

      if (e.altKey) return; // Alt+arrows are Back and Forward

      // Navigation shortcuts
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPreviousPage();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToNextPage();
      }

      // Zoom shortcuts
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomIn();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        zoomOut();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        fitToPage();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocused, containerRef, goToPreviousPage, goToNextPage, zoomIn, zoomOut, fitToPage]);
}
