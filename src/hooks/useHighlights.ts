import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { highlightService } from '@/services';
import { trashService } from '@/services/trash';
import type { Highlight, HighlightPosition } from '@/types';
import { mergeLineRects, type Rect } from '@/lib/highlightGeometry';
import { DEFAULT_HIGHLIGHT_COLOR } from '@/constants/highlight';
import { defaultHighlightColor } from '@/lib/highlightColors';
import { textNodeRects } from '@/components/pdf/selectionRects';
import { useToast } from '@/contexts/ToastContext';
import type { TextSelectionState } from './useTextSelection';
import { useSessionsContext } from './sessions/useSessionsContext';

// Links panels and the Links count refresh on this event.
const announceLinks = (...noteIds: Array<string | null | undefined>): void => {
  for (const noteId of noteIds) {
    if (noteId) window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));
  }
};

/** A comment as typed so far, not saved yet. */
export interface CommentDraft {
  note: string;
  linkedNoteId?: string;
}

export interface Pulse {
  id: string | null;
  n: number;
}

interface UseHighlightsOptions {
  documentId: string;
  currentPage: number;
  currentScale: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  textSelection: TextSelectionState | null;
  clearTextSelection: () => void;
}

export function useHighlights({
  documentId,
  currentPage,
  currentScale,
  canvasRef,
  textSelection,
  clearTextSelection,
}: UseHighlightsOptions) {
  const toast = useToast();
  const { currentSession } = useSessionsContext();
  const sessionId = currentSession?.id;
  const viewRef = useRef({ documentId, currentPage });
  viewRef.current = { documentId, currentPage };
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const highlightsRef = useRef<Highlight[]>([]);
  highlightsRef.current = highlights;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const draftRef = useRef<(CommentDraft & { id: string }) | null>(null);
  // Bumped on every activation so the other side (card or anchor) can flash to show where the pair is
  const [cardPulse, setCardPulse] = useState<Pulse>({ id: null, n: 0 });
  const [anchorPulse, setAnchorPulse] = useState<Pulse>({ id: null, n: 0 });

  const loadHighlights = useCallback(async (clear = true) => {
    if (!documentId || currentPage < 1) return;
    const reqDocId = documentId;
    const reqPage = currentPage;

    if (clear) setHighlights([]);

    try {
      const fetched = await highlightService.getByPage(reqDocId, reqPage);
      if (viewRef.current.documentId === reqDocId && viewRef.current.currentPage === reqPage) {
        setHighlights(fetched);
      }
    } catch (err) {
      console.error('Failed to load highlights:', err);
    }
  }, [documentId, currentPage]);

  // Save any in-progress draft text or clean up truly empty unlinked comment-only drafts on page/doc change.
  useEffect(() => {
    return () => {
      const abandonedId = editingIdRef.current;
      if (!abandonedId) return;
      const draft = highlightsRef.current.find((h) => h.id === abandonedId);
      const pending = draftRef.current?.id === abandonedId ? draftRef.current : null;
      draftRef.current = null;

      const trimmedNote = pending ? pending.note.trim() : draft?.note?.trim() ?? '';
      const linkedNoteId = pending ? pending.linkedNoteId : draft?.linked_note_id;

      const noteChanged = pending !== null && trimmedNote !== (draft?.note?.trim() ?? '');
      const linkChanged = pending !== null && linkedNoteId !== draft?.linked_note_id;

      if (noteChanged || linkChanged) {
        if (trimmedNote) {
          void highlightService.updateNote(abandonedId, trimmedNote).catch(() => {});
        }
        if (linkedNoteId && linkedNoteId !== draft?.linked_note_id) {
          void highlightService.linkToNote(abandonedId, linkedNoteId).catch(() => {});
        } else if (!linkedNoteId && draft?.linked_note_id) {
          void highlightService.unlinkFromNote(abandonedId).catch(() => {});
        }
      } else if (draft && draft.metadata?.kind === 'comment' && !trimmedNote && !linkedNoteId) {
        void highlightService.delete(abandonedId).catch(() => {});
      }
      setEditingId(null);
      setActiveId(null);
    };
  }, [documentId, currentPage]);

  useEffect(() => {
    loadHighlights();
  }, [loadHighlights]);

  // A highlight can come back from the Trash while its page is on screen.
  useEffect(() => {
    const reload = (e: Event): void => {
      if ((e as CustomEvent<{ documentId: string }>).detail.documentId === documentId) void loadHighlights(false);
    };
    window.addEventListener('highlights-changed', reload);
    return () => window.removeEventListener('highlights-changed', reload);
  }, [documentId, loadHighlights]);

  const addHighlight = useCallback(
    async (position: HighlightPosition, content?: string, kind?: 'comment', color = defaultHighlightColor()) => {
      const created = await highlightService.create(
        documentId,
        currentPage,
        position,
        content,
        kind ? undefined : color,
        kind,
        sessionId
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
      return created;
    },
    [documentId, currentPage, sessionId]
  );

  const markingRef = useRef(false);
  const createFromSelection = useCallback(async (kind?: 'comment', color?: string): Promise<Highlight | null> => {
    const canvas = canvasRef.current;
    // a second key press before the first is stored would mark the text twice
    if (markingRef.current || !textSelection?.range || !documentId || !canvas) return null;

    const rects = textNodeRects(textSelection.range);
    if (rects.length === 0) return null;

    const canvasRect = canvas.getBoundingClientRect();
    // One rect per visual line, in PDF coordinates (scale 1.0)
    const lineRects = mergeLineRects(
      rects.map((r) => ({
        x: (r.left - canvasRect.left) / currentScale,
        y: (r.top - canvasRect.top) / currentScale,
        width: r.width / currentScale,
        height: r.height / currentScale,
      }))
    );

    markingRef.current = true;
    try {
      const created = await addHighlight({ rects: lineRects }, textSelection.text, kind, color);
      if (kind === 'comment') {
        setActiveId(created.id);
        setEditingId(created.id);
      }
      window.getSelection()?.removeAllRanges();
      clearTextSelection();
      return created;
    } catch (err) {
      console.error('Failed to create highlight from selection:', err);
      return null;
    } finally {
      markingRef.current = false;
    }
  }, [textSelection, documentId, canvasRef, currentScale, addHighlight, clearTextSelection]);

  const createFromArea = useCallback(
    async (area: Rect, kind?: 'comment'): Promise<Highlight | null> => {
      try {
        const created = await addHighlight({ area }, undefined, kind);
        if (kind === 'comment') {
          setActiveId(created.id);
          setEditingId(created.id);
        }
        return created;
      } catch (err) {
        console.error('Failed to save a captured figure:', err);
        toast.error('Could not save the figure');
        return null;
      }
    },
    [addHighlight, toast]
  );

  const restoreHighlight = useCallback(async (snapshot: Highlight) => {
    try {
      const kind = snapshot.metadata?.kind;
      const recreated = await highlightService.create(
        snapshot.document_id,
        snapshot.page_number,
        snapshot.position_data,
        snapshot.content,
        kind ? undefined : snapshot.metadata?.color || DEFAULT_HIGHLIGHT_COLOR,
        kind,
        snapshot.session_id ?? undefined
      );
      if (snapshot.note) {
        await highlightService.updateNote(recreated.id, snapshot.note);
        recreated.note = snapshot.note;
      }
      if (snapshot.linked_note_id) {
        await highlightService.linkToNote(recreated.id, snapshot.linked_note_id);
        recreated.linked_note_id = snapshot.linked_note_id;
        announceLinks(snapshot.linked_note_id);
      }
      if (
        viewRef.current.documentId === snapshot.document_id &&
        viewRef.current.currentPage === snapshot.page_number
      ) {
        setHighlights((prev) => [...prev, recreated]);
      }
    } catch (err) {
      console.error('Failed to restore highlight:', err);
      toast.error('Failed to undo highlight deletion');
    }
  }, [toast]);

  const deleteHighlight = useCallback(
    async (highlight: Highlight, options?: { undoable?: boolean }) => {
      const undoable = options?.undoable ?? true;
      try {
        const removal = undoable
          ? await trashService.moveHighlight(highlight.id)
          : await highlightService.delete(highlight.id);
        if (removal !== 'missing') {
          announceLinks(highlight.linked_note_id);
          setHighlights((prev) => prev.filter((h) => h.id !== highlight.id));
          setActiveId((id) => (id === highlight.id ? null : id));
          setEditingId((id) => (id === highlight.id ? null : id));
          if (removal === 'trashed') {
            toast.showToast('Moved to Trash', 'trash', 8000, {
              label: 'Undo',
              onClick: () =>
                void trashService.restoreHighlight(highlight.id).catch((err) => {
                  console.error('Failed to restore highlight:', err);
                  toast.error('Failed to undo highlight deletion');
                }),
            });
          } else if (undoable) {
            let undone = false;
            toast.info('Highlight deleted', 5000, {
              label: 'Undo',
              onClick: () => {
                if (undone) return;
                undone = true;
                void restoreHighlight(highlight);
              },
            });
          }
        }
      } catch (err) {
        console.error('Failed to delete highlight:', err);
      }
    },
    [toast, restoreHighlight]
  );

  const changeColor = useCallback(async (highlight: Highlight, color: string): Promise<void> => {
    const paint = (value: string | undefined): void =>
      setHighlights((prev) => prev.map((h) => (h.id === highlight.id ? { ...h, metadata: { ...h.metadata, color: value } } : h)));
    paint(color);
    try {
      await highlightService.updateColor(highlight.id, color);
    } catch (err) {
      console.error('Failed to change the highlight color:', err);
      paint(highlight.metadata?.color);
      toast.error('Could not change the color');
    }
  }, [toast]);

  const saveNote = useCallback(async (highlight: Highlight, note: string, linkedNoteId: string | undefined) => {
    // A comment anchor without text or link has nothing to show, so it goes away
    if (highlight.metadata?.kind === 'comment' && !note && !linkedNoteId) {
      await deleteHighlight(highlight, { undoable: false });
      return;
    }
    await highlightService.updateNote(highlight.id, note);
    if (linkedNoteId && linkedNoteId !== highlight.linked_note_id) {
      await highlightService.linkToNote(highlight.id, linkedNoteId);
      announceLinks(linkedNoteId, highlight.linked_note_id);
    } else if (!linkedNoteId && highlight.linked_note_id) {
      await highlightService.unlinkFromNote(highlight.id);
      announceLinks(highlight.linked_note_id);
    }
    draftRef.current = null;
    setEditingId(null);
    await loadHighlights(false);
  }, [loadHighlights, deleteHighlight]);

  const cancelEdit = useCallback(async (highlight: Highlight) => {
    draftRef.current = null;
    setEditingId(null);
    if (highlight.metadata?.kind === 'comment' && !highlight.note && !highlight.linked_note_id) {
      await deleteHighlight(highlight, { undoable: false });
    }
  }, [deleteHighlight]);

  const setEditingDraft = useCallback((id: string, note: string, linkedNoteId?: string) => {
    draftRef.current = { id, note, linkedNoteId };
  }, []);
  // For a card that mounts again while it is being written: the column, the dock and the page each draw their own
  const draftOf = useCallback(
    (id: string): CommentDraft | undefined => (draftRef.current?.id === id ? draftRef.current : undefined),
    []
  );

  const activateFromAnchor = useCallback((id: string) => {
    setActiveId(id);
    setCardPulse((p) => ({ id, n: p.n + 1 }));
  }, []);

  const activateFromCard = useCallback((id: string | null) => {
    setActiveId(id);
    if (id) setAnchorPulse((p) => ({ id, n: p.n + 1 }));
  }, []);

  const pendingPulseIdRef = useRef<string | null>(null);

  const pulseHighlight = useCallback((id: string) => {
    if (highlightsRef.current.some((h) => h.id === id)) {
      pendingPulseIdRef.current = null;
      setAnchorPulse((p) => ({ id, n: p.n + 1 }));
    } else {
      // Wait for the target page's highlights to finish loading before pulsing
      pendingPulseIdRef.current = id;
    }
  }, []);

  useEffect(() => {
    const pending = pendingPulseIdRef.current;
    if (pending && highlights.some((h) => h.id === pending)) {
      pendingPulseIdRef.current = null;
      setAnchorPulse((p) => ({ id: pending, n: p.n + 1 }));
    }
  }, [highlights]);

  const startEdit = useCallback((id: string) => {
    setActiveId(id);
    setEditingId(id);
  }, []);

  return {
    highlights,
    activeId,
    cardPulse,
    anchorPulse,
    activateFromAnchor,
    activateFromCard,
    pulseHighlight,
    editingId,
    startEdit,
    cancelEdit,
    setEditingDraft,
    draftOf,
    createFromSelection,
    createFromArea,
    changeColor,
    saveNote,
    deleteHighlight,
  };
}
