import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Highlight } from '@/types';
import { anchorRects, scaleRects } from '@/lib/highlightGeometry';
import { floatCardPlacement, layoutCards } from '@/lib/commentLayout';
import {
  COMMENT_CARD_ESTIMATED_HEIGHT,
  COMMENT_CARD_GAP,
  COMMENT_COLUMN_TOP,
  COMMENT_CARD_MIN_WIDTH,
  COMMENT_COLUMN_WIDTH,
} from '@/constants/comments';
import CommentCard from './CommentCard';
import { hasComment } from '@/lib/comments';
import type { Pulse } from '@/hooks/useHighlights';

interface CommentColumnProps {
  highlights: Highlight[];
  currentScale: number;
  // 'column' lists every comment beside the page; 'overlay' floats only the active one (narrow viewer)
  mode: 'column' | 'overlay';
  pageWidth: number;
  pageHeight: number;
  showAll?: boolean; // overlay only: list every comment of the page instead of just the active one
  activeId: string | null;
  pulse: Pulse;
  editingId: string | null;
  onActivate: (id: string | null) => void;
  onStartEdit: (id: string) => void;
  onSave: (highlight: Highlight, note: string, linkedNoteId: string | undefined) => Promise<void>;
  onCancel: (highlight: Highlight) => void;
  onDraftChange?: (id: string, note: string, linkedNoteId: string | undefined) => void;
  onDelete: (highlight: Highlight) => void;
}

const CommentColumn: React.FC<CommentColumnProps> = ({
  highlights,
  currentScale,
  mode,
  pageWidth,
  pageHeight,
  showAll = false,
  activeId,
  pulse,
  editingId,
  onActivate,
  onStartEdit,
  onSave,
  onCancel,
  onDraftChange,
  onDelete,
}) => {
  const [heights, setHeights] = useState<Record<string, number>>({});

  const onHeight = useCallback((id: string, height: number) => {
    setHeights((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);

  const visible = useMemo(
    () =>
      highlights.filter((h) =>
        mode === 'overlay' && !showAll
          ? h.id === activeId || h.id === editingId
          : hasComment(h) || h.id === editingId
      ),
    [highlights, mode, showAll, activeId, editingId]
  );

  const placements = useMemo((): Map<string, React.CSSProperties> => {
    const rectsOf = (h: Highlight) => scaleRects(anchorRects(h.position_data), currentScale);
    const heightOf = (h: Highlight) => heights[h.id] ?? COMMENT_CARD_ESTIMATED_HEIGHT;

    if (mode === 'overlay' && !showAll) {
      const cardWidth = Math.min(COMMENT_COLUMN_WIDTH, pageWidth - COMMENT_CARD_GAP * 2);
      return new Map(
        visible.map((h) => [
          h.id,
          floatCardPlacement({
            rects: rectsOf(h),
            pageWidth,
            pageHeight,
            cardWidth,
            minCardWidth: COMMENT_CARD_MIN_WIDTH,
            cardHeight: heightOf(h),
            inset: COMMENT_CARD_GAP,
          }),
        ])
      );
    }

    const anchors = visible.map((h) => ({ id: h.id, anchorY: rectsOf(h)[0]?.y ?? 0, height: heightOf(h) }));
    const tops = layoutCards(anchors, COMMENT_CARD_GAP, editingId ?? activeId ?? undefined, mode === 'column' ? COMMENT_COLUMN_TOP : 0);
    // overlay "show all" lists the cards over the right side of the page
    const box = mode === 'column' ? { left: 0, right: 0 } : { left: Math.max(0, pageWidth - COMMENT_COLUMN_WIDTH - COMMENT_CARD_GAP), width: COMMENT_COLUMN_WIDTH };
    return new Map(tops.map((p) => [p.id, { ...box, top: p.top }]));
  }, [visible, heights, currentScale, activeId, editingId, mode, showAll, pageWidth, pageHeight]);

  // Cards glide to their new place when others change; a zoom moves every highlight at once, so cards must not lag behind it.
  const lastScale = useRef(currentScale);
  const glide = lastScale.current === currentScale;
  useEffect(() => {
    lastScale.current = currentScale;
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (editingId) return;
      if ((e.target as Element).closest('[data-comment-card],[role="menu"]')) return;
      onActivate(null);
    };
    // Esc closes the open card; preventDefault tells the layout not to close the split view as well
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || editingId || !activeId) return;
      e.preventDefault();
      onActivate(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [editingId, activeId, onActivate]);

  return (
    <>
      {visible.map((h) => {
        const { top = 0, ...box } = placements.get(h.id) ?? {};
        return (
        <div
          key={h.id}
          className="motion-fade"
          style={{
            position: 'absolute',
            top: 0,
            ...box,
            transform: `translateY(${top}px)`,
            transition: glide ? 'transform 180ms ease-out' : 'none',
            pointerEvents: 'auto',
          }}
        >
          <CommentCard
            highlight={h}
            active={h.id === activeId}
            pulseN={pulse.id === h.id ? pulse.n : 0}
            editing={h.id === editingId}
            onActivate={() => onActivate(h.id)}
            onStartEdit={() => onStartEdit(h.id)}
            onSave={(note, linkedNoteId) => onSave(h, note, linkedNoteId)}
            onCancel={() => onCancel(h)}
            onDraftChange={onDraftChange ? (note, linkedNoteId) => onDraftChange(h.id, note, linkedNoteId) : undefined}
            onDelete={() => onDelete(h)}
            onHeight={onHeight}
          />
        </div>
        );
      })}
    </>
  );
};

export default CommentColumn;
