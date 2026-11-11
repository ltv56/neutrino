import { useCallback, useEffect, useState, type RefObject } from 'react';
import { highlightService } from '@/services';
import type { Highlight, HighlightPosition } from '@/types';
import { mergeLineRects } from '@/lib/highlightGeometry';
import { DEFAULT_HIGHLIGHT_COLOR, MIN_SELECTION_SIZE } from '@/constants/highlight';
import type { TextSelectionState } from './useTextSelection';

interface Point {
  x: number;
  y: number;
}

interface UseHighlightsOptions {
  documentId: string;
  currentPage: number;
  currentScale: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  toolMode: 'select' | 'highlight';
  textSelection: TextSelectionState | null;
  clearTextSelection: () => void;
}

export function useHighlights({
  documentId,
  currentPage,
  currentScale,
  canvasRef,
  toolMode,
  textSelection,
  clearTextSelection,
}: UseHighlightsOptions) {
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [editingHighlight, setEditingHighlight] = useState<Highlight | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectionStart, setSelectionStart] = useState<Point | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<Point | null>(null);

  const loadHighlights = useCallback(async () => {
    if (!documentId || currentPage < 1) return;

    setHighlights([]);

    try {
      setHighlights(await highlightService.getByPage(documentId, currentPage));
    } catch (err) {
      console.error('Failed to load highlights:', err);
    }
  }, [documentId, currentPage]);

  useEffect(() => {
    loadHighlights();
  }, [loadHighlights]);

  const addHighlight = useCallback(
    async (position: HighlightPosition, content?: string) => {
      const created = await highlightService.create(
        documentId,
        currentPage,
        position,
        content,
        DEFAULT_HIGHLIGHT_COLOR
      );
      setHighlights((prev) => [...prev, created]);
      window.dispatchEvent(new CustomEvent('highlight-created', {
        detail: {
          highlightId: created.id,
          documentId,
          pageNumber: currentPage,
          content: created.content,
        },
      }));
    },
    [documentId, currentPage]
  );

  const createFromSelection = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!textSelection?.range || !documentId || !canvas) return;

    const rects = textSelection.range.getClientRects();
    if (rects.length === 0) return;

    const canvasRect = canvas.getBoundingClientRect();
    // One rect per visual line, in PDF coordinates (scale 1.0)
    const lineRects = mergeLineRects(
      Array.from(rects).map((r) => ({
        x: (r.left - canvasRect.left) / currentScale,
        y: (r.top - canvasRect.top) / currentScale,
        width: r.width / currentScale,
        height: r.height / currentScale,
      }))
    );

    try {
      await addHighlight({ rects: lineRects }, textSelection.text);
      window.getSelection()?.removeAllRanges();
      clearTextSelection();
    } catch (err) {
      console.error('Failed to create highlight from selection:', err);
    }
  }, [textSelection, documentId, canvasRef, currentScale, addHighlight, clearTextSelection]);

  const toCanvasPoint = useCallback(
    (e: React.MouseEvent<HTMLDivElement>): Point | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const canvasRect = canvas.getBoundingClientRect();
      return { x: e.clientX - canvasRect.left, y: e.clientY - canvasRect.top };
    },
    [canvasRef]
  );

  const resetDrag = useCallback(() => {
    setIsSelecting(false);
    setSelectionStart(null);
    setSelectionEnd(null);
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (toolMode !== 'highlight') return;
    const point = toCanvasPoint(e);
    if (!point) return;
    setIsSelecting(true);
    setSelectionStart(point);
    setSelectionEnd(point);
  }, [toolMode, toCanvasPoint]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isSelecting) return;
    const point = toCanvasPoint(e);
    if (point) setSelectionEnd(point);
  }, [isSelecting, toCanvasPoint]);

  const handleMouseUp = useCallback(async () => {
    if (toolMode !== 'highlight' || !isSelecting || !selectionStart || !selectionEnd || !documentId) {
      resetDrag();
      return;
    }

    const width = Math.abs(selectionEnd.x - selectionStart.x);
    const height = Math.abs(selectionEnd.y - selectionStart.y);
    if (width < MIN_SELECTION_SIZE || height < MIN_SELECTION_SIZE) {
      resetDrag();
      return;
    }

    // PDF coordinates (scale 1.0) so highlights survive zooming
    const position: HighlightPosition = {
      x: Math.min(selectionStart.x, selectionEnd.x) / currentScale,
      y: Math.min(selectionStart.y, selectionEnd.y) / currentScale,
      width: width / currentScale,
      height: height / currentScale,
    };

    try {
      await addHighlight(position);
    } catch (err) {
      console.error('Failed to create highlight:', err);
    }
    resetDrag();
  }, [toolMode, isSelecting, selectionStart, selectionEnd, documentId, currentScale, addHighlight, resetDrag]);

  const saveNote = useCallback(async (highlightId: string, note: string) => {
    await highlightService.updateNote(highlightId, note);
    // Reload to pick up the updated linked_note_id
    await loadHighlights();
  }, [loadHighlights]);

  const deleteHighlight = useCallback(async (highlight: Highlight) => {
    try {
      if (await highlightService.delete(highlight.id)) {
        setHighlights((prev) => prev.filter((h) => h.id !== highlight.id));
      }
    } catch (err) {
      console.error('Failed to delete highlight:', err);
    }
  }, []);

  return {
    highlights,
    editingHighlight,
    setEditingHighlight,
    isSelecting,
    selectionStart,
    selectionEnd,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    createFromSelection,
    saveNote,
    deleteHighlight,
  };
}
