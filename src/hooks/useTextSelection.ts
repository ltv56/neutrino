import { useEffect, useState, type RefObject } from 'react';
import { textNodeRects } from '@/components/pdf/selectionRects';

export interface TextSelectionState {
  text: string;
  range: Range | null;
  position: { x: number; y: number };
}

interface UseTextSelectionOptions {
  textLayerRef: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  currentPage: number;
  isTextLayerReady: boolean;
}

interface UseTextSelectionResult {
  textSelection: TextSelectionState | null;
  clearTextSelection: () => void;
}

export function useTextSelection({
  textLayerRef,
  enabled,
  currentPage,
  isTextLayerReady,
}: UseTextSelectionOptions): UseTextSelectionResult {
  const [textSelection, setTextSelection] = useState<TextSelectionState | null>(null);

  useEffect(() => {
    if (!enabled) {
      setTextSelection(null);
      return;
    }

    const textLayerElement = textLayerRef.current;
    if (!textLayerElement) return;

    // While dragging the selection changes on every move; the toolbar only follows once the mouse is released
    const handleSelectionChange = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || !selection.toString().trim()) {
        setTextSelection(null);
      }
    };

    const showSelectionToolbar = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;

      const selectedText = selection.toString().trim();
      if (!selectedText) return;

      if (!selection.anchorNode || !textLayerElement.contains(selection.anchorNode)) return;

      const range = selection.getRangeAt(0);
      const lineRects = textNodeRects(range);
      if (lineRects.length === 0) return;
      const first = lineRects[0];
      const last = lineRects[lineRects.length - 1];
      const textLayerRect = textLayerElement.getBoundingClientRect();

      setTextSelection({
        text: selectedText,
        range,
        // below the selection, starting at its first character (like Google Docs)
        position: {
          x: first.left - textLayerRect.left,
          y: last.bottom - textLayerRect.top,
        },
      });
    };

    // Same trick as pdf.js: while the button is down, endOfContent covers the layer so the
    // selection does not jump when the pointer crosses gaps between spans.
    const handleMouseDown = () => {
      setTextSelection(null);
      if (!textLayerElement.querySelector('.endOfContent')) {
        const end = window.document.createElement('div');
        end.className = 'endOfContent';
        textLayerElement.append(end);
      }
      textLayerElement.classList.add('selecting');
    };
    // Released outside the layer still ends the drag, so listen on the window document
    const handleMouseUp = () => {
      textLayerElement.classList.remove('selecting');
      setTimeout(showSelectionToolbar, 0); // the browser finalizes the selection after mouseup
    };

    window.document.addEventListener('selectionchange', handleSelectionChange);
    textLayerElement.addEventListener('mousedown', handleMouseDown);
    window.document.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.document.removeEventListener('selectionchange', handleSelectionChange);
      textLayerElement.removeEventListener('mousedown', handleMouseDown);
      window.document.removeEventListener('mouseup', handleMouseUp);
      textLayerElement.classList.remove('selecting');
    };
  }, [enabled, currentPage, isTextLayerReady, textLayerRef]);

  return { textSelection, clearTextSelection: () => setTextSelection(null) };
}
