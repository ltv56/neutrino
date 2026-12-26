import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Highlight, HighlightRect } from '@/types';
import { anchorRects, scaleRects } from '@/lib/highlightGeometry';
import { floatCardPlacement, layoutCards, layoutWithLead, packCards, type CardInput, type CardPlacement } from '@/lib/commentLayout';
import {
  COMMENT_CARD_ESTIMATED_HEIGHT,
  COMMENT_CARD_GAP,
  COMMENT_COLUMN_TOP,
  COMMENT_CARD_MIN_WIDTH,
  COMMENT_COLUMN_WIDTH,
} from '@/constants/comments';
import type { PageCitation } from '@/lib/citations/citedAt';
import { CitedPaperCard } from './CitedPaper';
import CommentCard from './CommentCard';
import { hasComment } from '@/lib/comments';
import type { CommentDraft, Pulse } from '@/hooks/useHighlights';

/** A citation shown beside the page. */
export interface CitedBeside {
  cited: PageCitation[];
  /** Where it stands at scale 1; null on another page. */
  rect: HighlightRect | null;
  onShowReference: () => void;
  onClose: () => void;
}

interface CommentColumnProps {
  highlights: Highlight[];
  currentScale: number;
  // 'column' lists every comment beside the page; 'overlay' floats only the active one (narrow viewer)
  mode: 'column' | 'overlay';
  pageWidth: number;
  pageHeight: number;
  pack?: boolean; // column only: stack cards from the top instead of beside their highlights
  beside?: CitedBeside | null; // column only
  activeId: string | null;
  pulse: Pulse;
  editingId: string | null;
  onActivate: (id: string | null) => void;
  onStartEdit: (id: string) => void;
  onSave: (highlight: Highlight, note: string, linkedNoteId: string | undefined) => Promise<void>;
  onCancel: (highlight: Highlight) => void;
  onDraftChange?: (id: string, note: string, linkedNoteId: string | undefined) => void;
  draftOf?: (id: string) => CommentDraft | undefined;
  onDelete: (highlight: Highlight) => void;
  onColor: (highlight: Highlight, color: string) => void;
  sourceOf?: (highlight: Highlight) => string | undefined;
  onOpenNote: (noteId: string, title: string) => void;
}

// Where on a card's left edge the link ends: level with its first line.
const CARD_LINK_Y = 18;
// Never the id of a highlight, those are UUIDs
const CITED_ID = 'cited-paper';
// The column starts this far right of the page.
const COLUMN_OFFSET = 4;

const CommentColumn: React.FC<CommentColumnProps> = ({
  highlights,
  currentScale,
  mode,
  pageWidth,
  pageHeight,
  pack = false,
  beside = null,
  activeId,
  pulse,
  editingId,
  onActivate,
  onStartEdit,
  onSave,
  onCancel,
  onDraftChange,
  draftOf,
  onDelete,
  onColor,
  sourceOf,
  onOpenNote,
}) => {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const onHeight = useCallback((id: string, height: number) => {
    setHeights((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);
  const onCitedHeight = useCallback((height: number) => onHeight(CITED_ID, height), [onHeight]);
  const hasCited = beside !== null;
  const citedRect = beside?.rect ?? null;

  const visible = useMemo(
    () =>
      highlights.filter((h) =>
        mode === 'overlay'
          ? h.id === activeId || h.id === editingId
          : hasComment(h) || h.id === editingId
      ),
    [highlights, mode, activeId, editingId]
  );

  const placements = useMemo((): Map<string, React.CSSProperties> => {
    const rectsOf = (h: Highlight) => scaleRects(anchorRects(h.position_data), currentScale);
    const heightOf = (h: Highlight) => heights[h.id] ?? COMMENT_CARD_ESTIMATED_HEIGHT;

    if (mode === 'overlay') {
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
    const lead: CardInput | null = hasCited
      ? { id: CITED_ID, anchorY: (citedRect?.y ?? 0) * currentScale, height: heights[CITED_ID] ?? COMMENT_CARD_ESTIMATED_HEIGHT }
      : null;
    let tops: CardPlacement[];
    if (!pack || mode !== 'column') {
      const pivot = editingId ?? activeId ?? lead?.id;
      tops = layoutCards(lead ? [...anchors, lead] : anchors, COMMENT_CARD_GAP, pivot, COMMENT_COLUMN_TOP);
    } else if (lead) tops = layoutWithLead(lead, anchors, COMMENT_CARD_GAP, pageHeight);
    else tops = packCards(anchors, COMMENT_CARD_GAP, COMMENT_COLUMN_TOP);
    return new Map(tops.map((p) => [p.id, { left: 0, right: 0, top: p.top }]));
  }, [visible, heights, currentScale, activeId, editingId, mode, pack, pageWidth, pageHeight, hasCited, citedRect]);

  // A packed card no longer sits beside its passage, so the selected or hovered one is joined to it by a line.
  const linked = pack && mode === 'column' ? visible.find((h) => h.id === (editingId ?? activeId ?? hoveredId)) : undefined;
  const link = (() => {
    const rects = linked ? scaleRects(anchorRects(linked.position_data), currentScale) : [];
    const top = linked ? placements.get(linked.id)?.top : undefined;
    if (!rects.length || typeof top !== 'number') return null;
    const start = rects[0];
    return { x1: start.x + start.width, y1: start.y + start.height / 2, y2: top + CARD_LINK_Y };
  })();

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
      {link && (
        <svg
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: -(pageWidth + COLUMN_OFFSET),
            top: 0,
            width: pageWidth + COLUMN_OFFSET,
            height: pageHeight,
            overflow: 'visible',
            pointerEvents: 'none',
          }}
        >
          <path
            d={`M ${link.x1} ${link.y1} L ${pageWidth + COLUMN_OFFSET} ${link.y2}`}
            stroke="var(--fg-tertiary)"
            strokeWidth="1"
            fill="none"
            opacity="0.7"
          />
          <circle cx={link.x1} cy={link.y1} r="2.5" fill="var(--fg-tertiary)" />
        </svg>
      )}
      {beside && (
        <div
          className="motion-fade"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            transform: `translateY(${placements.get(CITED_ID)?.top ?? 0}px)`,
            transition: glide ? 'transform 180ms ease-out' : 'none',
          }}
        >
          <CitedPaperCard
            cited={beside.cited}
            onShowReference={beside.onShowReference}
            onClose={beside.onClose}
            onHeight={onCitedHeight}
          />
        </div>
      )}
      {visible.map((h) => {
        const { top = 0, ...box } = placements.get(h.id) ?? {};
        return (
        <div
          key={h.id}
          className="motion-fade"
          onMouseEnter={() => setHoveredId(h.id)}
          onMouseLeave={() => setHoveredId(null)}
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
            draft={draftOf?.(h.id)}
            onDelete={() => onDelete(h)}
            onColor={(color) => onColor(h, color)}
            source={sourceOf?.(h)}
            onOpenNote={onOpenNote}
            onHeight={onHeight}
          />
        </div>
        );
      })}
    </>
  );
};

export default CommentColumn;
