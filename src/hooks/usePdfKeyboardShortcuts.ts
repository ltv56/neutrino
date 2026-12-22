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
  openFind: () => void;
  /** Set while the find bar is open and Esc should close it. */
  closeFind?: () => void;
}

// What Esc and the other keys belong to while it is open
const OVERLAYS = '[role="dialog"], .command-palette-content, [role="menu"]';

export function usePdfKeyboardShortcuts({
  isFocused,
  containerRef,
  goToPreviousPage,
  goToNextPage,
  zoomIn,
  zoomOut,
  fitToPage,
  openFind,
  closeFind,
}: PdfShortcutActions): void {
  // Only in the focused pane, and when focus is not in an input, editor or modal
  useEffect(() => {
    if (!isFocused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const overlayOpen = window.document.querySelector(OVERLAYS) !== null;
      // Works from the sidebar and small inputs too, but not from text being written
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (e.defaultPrevented || overlayOpen || target?.closest('.cm-editor, textarea, [contenteditable="true"]')) return;
        e.preventDefault();
        openFind();
        return;
      }
      if (isEditableEventTarget(target)) return;
      if (overlayOpen) return;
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
  }, [isFocused, containerRef, goToPreviousPage, goToNextPage, zoomIn, zoomOut, fitToPage, openFind]);

  // Captured, so nothing else spends this Esc; a field being edited outside the bar keeps its own
  useEffect(() => {
    if (!isFocused || !closeFind) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || window.document.querySelector(OVERLAYS)) return;
      const target = e.target as HTMLElement | null;
      if (isEditableEventTarget(target) && !target?.closest('[role="search"]')) return;
      e.preventDefault();
      closeFind();
    };
    window.document.addEventListener('keydown', handleEscape, true);
    return () => window.document.removeEventListener('keydown', handleEscape, true);
  }, [isFocused, closeFind]);
}
