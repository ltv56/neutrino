import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Highlight } from '@/types';
import { anchorRects } from '@/lib/highlightGeometry';
import { layoutCards } from '@/lib/commentLayout';
import { COMMENT_CARD_ESTIMATED_HEIGHT, COMMENT_CARD_GAP, COMMENT_COLUMN_TOP } from '@/constants/comments';
import CommentCard from './CommentCard';
import { hasComment } from '@/lib/comments';
import type { Pulse } from '@/hooks/useHighlights';

interface CommentColumnProps {
  highlights: Highlight[];
  currentScale: number;
  // 'column' lists every comment beside the page; 'overlay' floats only the active one (narrow viewer)
  mode: 'column' | 'overlay';
  showAll?: boolean; // overlay only: list every comment of the page instead of just the active one
  activeId: string | null;
  pulse: Pulse;
  editingId: string | null;
  onActivate: (id: string | null) => void;
  onStartEdit: (id: string) => void;
  onSave: (highlight: Highlight, note: string, linkedNoteId: string | undefined) => Promise<void>;
  onCancel: (highlight: Highlight) => void;
  onDelete: (highlight: Highlight) => void;
}

const CommentColumn: React.FC<CommentColumnProps> = ({
  highlights,
  currentScale,
  mode,
  showAll = false,
  activeId,
  pulse,
  editingId,
  onActivate,
  onStartEdit,
  onSave,
  onCancel,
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

  const placements = useMemo(() => {
    const anchors = visible.map((h) => ({
      id: h.id,
      anchorY: (anchorRects(h.position_data)[0]?.y ?? 0) * currentScale,
      height: heights[h.id] ?? COMMENT_CARD_ESTIMATED_HEIGHT,
    }));
    return new Map(
      layoutCards(anchors, COMMENT_CARD_GAP, editingId ?? activeId ?? undefined, mode === 'column' ? COMMENT_COLUMN_TOP : 0).map((p) => [p.id, p.top])
    );
  }, [visible, heights, currentScale, activeId, editingId, mode]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (editingId) return;
      if ((e.target as Element).closest('[data-comment-card]')) return;
      onActivate(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [editingId, onActivate]);

  return (
    <>
      {visible.map((h) => (
        <div
          key={h.id}
          style={{ position: 'absolute', left: 0, right: 0, top: placements.get(h.id) ?? 0, pointerEvents: 'auto' }}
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
            onDelete={() => onDelete(h)}
            onHeight={onHeight}
          />
        </div>
      ))}
    </>
  );
};

export default CommentColumn;
