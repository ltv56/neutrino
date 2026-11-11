import React, { useEffect, useRef, useState } from 'react';
import type { Highlight } from '@/types';
import { DEFAULT_HIGHLIGHT_COLOR, displayHighlightColor } from '@/constants/highlight';
import { anchorRects, type Rect } from '@/lib/highlightGeometry';
import { anchorLanes, hitsAt, overlapGroups } from '@/lib/anchorLanes';
import { hasComment, isCommentOnly } from '@/lib/comments';
import type { Pulse } from '@/hooks/useHighlights';
import { Pencil, Link2, MessageSquare, Trash2 } from 'lucide-react';

interface HighlightOverlayProps {
  highlights: Highlight[];
  canvasWidth: number;
  canvasHeight: number;
  currentScale: number; // Current viewport scale for coordinate conversion
  toolMode: 'select' | 'highlight'; // Current tool mode affects pointer events
  onHighlightClick?: (highlight: Highlight) => void;
  onHighlightDelete?: (highlight: Highlight) => void;
  onAnchorActivate?: (highlight: Highlight) => void; // marker or commented text clicked
  activeId?: string | null; // its comment card is open: draw the anchor stronger
  anchorPulse?: Pulse; // its card was clicked: flash the anchor
}

const CANVAS_OFFSET = 16; // canvas is centered with 16px padding in the viewer
const HIGHLIGHT_OPACITY = 0.38;
const ACTIVE_HIGHLIGHT_OPACITY = 0.75;
const TOOLBAR_HEIGHT = 26;
const CONFIRM_MS = 3000;
const MARKER_W = 20;
const MARKER_H = 18;
const HOVER_PAD = 3;
const LEAVE_DELAY_MS = 120;

const pdfRects = (highlight: Highlight): Rect[] => anchorRects(highlight.position_data);
const FLASH_MS = 700;
const LANE_GAP = 3;
const MAX_LANE = 1;


/**
 * SVG overlay that renders highlights on top of PDF canvas
 * Highlights are stored in PDF coordinates (scale 1.0) and scaled to canvas coordinates for display
 */
const HighlightOverlay: React.FC<HighlightOverlayProps> = ({
  highlights,
  canvasWidth,
  canvasHeight,
  currentScale,
  toolMode,
  onHighlightClick,
  onHighlightDelete,
  onAnchorActivate,
  activeId,
  anchorPulse,
}) => {
  const [hoveredHighlight, setHoveredHighlight] = useState<Highlight | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // Highlights with a comment get their Edit/Delete beside the margin marker, plain ones above the text
  const [hoverFromMarker, setHoverFromMarker] = useState(false);
  const latest = useRef({ activeId, onAnchorActivate, toolMode });
  latest.current = { activeId, onAnchorActivate, toolMode };

  useEffect(() => {
    if (!anchorPulse?.id) return;
    setFlashId(anchorPulse.id);
    const timer = setTimeout(() => setFlashId(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [anchorPulse]);

  const setHover = (highlight: Highlight | null) => {
    hoveredIdRef.current = highlight?.id ?? null;
    setHoveredHighlight(highlight);
  };

  const handleMouseEnter = (highlight: Highlight) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    if (hoveredIdRef.current !== highlight.id) setHover(highlight);
  };

  const handleMouseLeave = () => {
    if (hoverTimeoutRef.current) return;
    hoverTimeoutRef.current = setTimeout(() => {
      hoverTimeoutRef.current = null;
      setHover(null);
    }, LEAVE_DELAY_MS);
  };

  // Two clicks to delete: the first arms the button, it disarms itself after a few seconds
  const handleDeleteClick = (highlight: Highlight) => {
    if (confirmingId === highlight.id) {
      if (confirmTimeoutRef.current) clearTimeout(confirmTimeoutRef.current);
      setConfirmingId(null);
      onHighlightDelete?.(highlight);
      return;
    }
    setConfirmingId(highlight.id);
    if (confirmTimeoutRef.current) clearTimeout(confirmTimeoutRef.current);
    confirmTimeoutRef.current = setTimeout(() => setConfirmingId(null), CONFIRM_MS);
  };

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
      if (confirmTimeoutRef.current) clearTimeout(confirmTimeoutRef.current);
    };
  }, []);

  const scaled = (rects: Rect[]): Rect[] =>
    rects.map((r) => ({
      x: r.x * currentScale,
      y: r.y * currentScale,
      width: r.width * currentScale,
      height: r.height * currentScale,
    }));

  // Hover is a plain coordinate test on the page container: no element sits over the text layer,
  // so text selection and dragging are never intercepted.
  useEffect(() => {
    const host = svgRef.current?.parentElement;
    if (!host) return;

    const textLayer = host.querySelector<HTMLElement>('.textLayer');
    const shapes = highlights.map((h) => ({ id: h.id, rects: scaled(pdfRects(h)) }));
    const byId = new Map(highlights.map((h) => [h.id, h]));
    const pointOf = (e: MouseEvent) => {
      const box = host.getBoundingClientRect();
      return { x: e.clientX - box.left - CANVAS_OFFSET, y: e.clientY - box.top };
    };

    const onMove = (e: MouseEvent) => {
      if (e.buttons !== 0) return;
      if ((e.target as Element).closest('[role="toolbar"]')) return;
      const ids = hitsAt(pointOf(e), shapes, HOVER_PAD);
      const hit = ids.length ? byId.get(ids[0]) : undefined;
      if (textLayer) textLayer.style.cursor = ids.some((id) => hasComment(byId.get(id)!)) ? 'pointer' : '';
      if (hit) {
        setHoverFromMarker(false);
        handleMouseEnter(hit);
      } else if (hoveredIdRef.current) handleMouseLeave();
    };
    // Overlapping comments: a click picks the most specific one, the next click on the same spot the wider one
    const onClick = (e: MouseEvent) => {
      if (latest.current.toolMode !== 'select') return;
      if ((e.target as Element).closest('[role="toolbar"],[data-comment-card]')) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const ids = hitsAt(pointOf(e), shapes.filter((s) => hasComment(byId.get(s.id)!)), HOVER_PAD);
      if (ids.length === 0) return;
      const at = ids.indexOf(latest.current.activeId ?? '');
      latest.current.onAnchorActivate?.(byId.get(ids[(at + 1) % ids.length])!);
    };
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element).closest('[role="toolbar"]')) return;
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
        hoverTimeoutRef.current = null;
      }
      setHover(null);
    };

    host.addEventListener('mousemove', onMove);
    host.addEventListener('mousedown', onDown);
    host.addEventListener('click', onClick);
    host.addEventListener('mouseleave', handleMouseLeave);
    return () => {
      if (textLayer) textLayer.style.cursor = '';
      host.removeEventListener('click', onClick);
      host.removeEventListener('mousemove', onMove);
      host.removeEventListener('mousedown', onDown);
      host.removeEventListener('mouseleave', handleMouseLeave);
    };
    // handlers only touch refs and setState, so they stay stable between renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlights, currentScale]);

  if (highlights.length === 0) {
    return null;
  }

  const lanes = anchorLanes(
    highlights
      .filter(isCommentOnly)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((h) => ({ id: h.id, rects: scaled(pdfRects(h)) }))
  );

  // One margin marker per cluster of overlapping comments, in line with its first member's last line
  const byId = new Map(highlights.map((h) => [h.id, h]));
  const commentShapes = highlights
    .filter(hasComment)
    .sort((x, y) => x.created_at.localeCompare(y.created_at))
    .map((h) => ({ id: h.id, rects: scaled(pdfRects(h)) }));
  const shapeById = new Map(commentShapes.map((sh) => [sh.id, sh]));
  const markerGroups = overlapGroups(commentShapes);

  return (
    <>
      <svg
        ref={svgRef}
        style={{
          position: 'absolute',
          top: 0,
          left: `${CANVAS_OFFSET}px`,
          width: canvasWidth,
          height: canvasHeight,
          pointerEvents: 'none',
          zIndex: 3,
        }}
        viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        {highlights.map((highlight) => {
          const commentOnly = isCommentOnly(highlight);
          const lane = Math.min(lanes.get(highlight.id) ?? 0, MAX_LANE);
          const flashing = highlight.id === flashId;
          const color = displayHighlightColor(highlight.metadata?.color || DEFAULT_HIGHLIGHT_COLOR);
          const canvasRects = scaled(pdfRects(highlight));

          return (
            <g key={highlight.id}>
              {/* Opacity on the group: one highlight never darkens against itself */}
              <g
                opacity={flashing ? 1 : highlight.id === activeId ? ACTIVE_HIGHLIGHT_OPACITY : HIGHLIGHT_OPACITY}
                style={{ mixBlendMode: 'multiply', transition: 'opacity 150ms' }}
              >
                {canvasRects.map((rect, idx) => (
                  <rect
                    key={`${highlight.id}-${idx}`}
                    x={rect.x}
                    y={rect.y}
                    width={rect.width}
                    height={rect.height}
                    rx={2}
                    fill={commentOnly ? 'transparent' : color}
                    style={{
                      pointerEvents: toolMode === 'select' ? 'none' : 'auto',
                      cursor: toolMode === 'select' ? 'default' : 'pointer',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onHighlightClick?.(highlight);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onHighlightDelete?.(highlight);
                    }}
                  />
                ))}
              </g>

              {commentOnly &&
                canvasRects.map((rect, idx) => (
                  <line
                    key={`${highlight.id}-ul-${idx}`}
                    x1={rect.x}
                    x2={rect.x + rect.width}
                    y1={rect.y + rect.height + lane * LANE_GAP}
                    y2={rect.y + rect.height + lane * LANE_GAP}
                    stroke="var(--info)"
                    strokeWidth={flashing ? 3.5 : highlight.id === activeId ? 2.5 : 1.5}
                    strokeDasharray={highlight.id === activeId ? undefined : '2 3'}
                  />
                ))}
            </g>
          );
        })}

        {markerGroups.map((ids) => {
          const members = ids.map((id) => byId.get(id)!);
          const lastRect = shapeById.get(ids[0])!.rects.slice(-1)[0];
          const cx = canvasWidth - MARKER_W / 2 - 6;
          const cy = lastRect.y + lastRect.height / 2;
          const activeAt = ids.indexOf(activeId ?? '');
          const isActive = activeAt !== -1;
          const next = byId.get(ids[(activeAt + 1) % ids.length])!;
          const linkOnly = members.length === 1 && !members[0].note && !isCommentOnly(members[0]);
          const Icon = linkOnly ? Link2 : MessageSquare;
          return (
            <g key={ids.join('-')} opacity={isActive ? 1 : 0.85}>
              <rect
                x={cx - MARKER_W / 2}
                y={cy - MARKER_H / 2}
                width={MARKER_W}
                height={MARKER_H}
                rx={6}
                fill="var(--info)"
                stroke={isActive ? 'var(--info-text)' : 'none'}
                strokeWidth="2"
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                onClick={() => onAnchorActivate?.(next)}
                onMouseEnter={() => {
                  setHoverFromMarker(true);
                  handleMouseEnter(byId.get(isActive ? ids[activeAt] : ids[0])!);
                }}
                onMouseLeave={handleMouseLeave}
              />
              <foreignObject x={cx - 6} y={cy - 6} width="12" height="12" style={{ pointerEvents: 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                  <Icon size={11} color="white" strokeWidth={2.25} />
                </div>
              </foreignObject>
              {ids.length > 1 && (
                <g style={{ pointerEvents: 'none' }}>
                  <circle cx={cx + MARKER_W / 2 - 1} cy={cy - MARKER_H / 2 + 1} r={7} fill="#0b1220" />
                  <text
                    x={cx + MARKER_W / 2 - 1}
                    y={cy - MARKER_H / 2 + 1}
                    fill="white"
                    fontSize="9"
                    fontWeight="600"
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {ids.length}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {hoveredHighlight && (!hasComment(hoveredHighlight) || hoverFromMarker) && (() => {
        const rects = scaled(pdfRects(hoveredHighlight));
        const first = rects[0];
        const armed = confirmingId === hoveredHighlight.id;
        const group = markerGroups.find((g) => g.includes(hoveredHighlight.id));
        const markerRect = group ? shapeById.get(group[0])!.rects.slice(-1)[0] : null;
        const placement: React.CSSProperties = markerRect
          ? {
              left: `${CANVAS_OFFSET + canvasWidth - MARKER_W - 12}px`,
              top: `${markerRect.y + markerRect.height / 2 - TOOLBAR_HEIGHT / 2}px`,
              transform: 'translateX(-100%)',
            }
          : {
              left: `${CANVAS_OFFSET + first.x}px`,
              top: `${Math.max(0, first.y - TOOLBAR_HEIGHT - 2)}px`,
            };

        return (
          <>
            <div
              role="toolbar"
              aria-label="Highlight actions"
              onMouseEnter={() => handleMouseEnter(hoveredHighlight)}
              onMouseLeave={handleMouseLeave}
              style={{
                position: 'absolute',
                ...placement,
                height: `${TOOLBAR_HEIGHT}px`,
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                padding: '2px',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
                zIndex: 999,
              }}
            >
              <ToolbarButton label="Edit note" onClick={() => onHighlightClick?.(hoveredHighlight)}>
                <Pencil size={13} />
              </ToolbarButton>
              <ToolbarButton
                label={armed ? 'Click again to delete' : 'Delete highlight'}
                danger={armed}
                onClick={() => handleDeleteClick(hoveredHighlight)}
              >
                <Trash2 size={13} />
                {armed && <span style={{ fontSize: '11px', marginLeft: '4px' }}>Delete?</span>}
              </ToolbarButton>
            </div>
          </>
        );
      })()}
    </>
  );
};

interface ToolbarButtonProps {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({ label, danger, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      height: '22px',
      padding: '0 6px',
      border: 'none',
      borderRadius: '4px',
      background: danger ? 'var(--danger)' : 'transparent',
      color: danger ? 'white' : 'var(--fg-secondary)',
      cursor: 'pointer',
    }}
    onMouseEnter={(e) => {
      if (!danger) e.currentTarget.style.background = 'var(--bg-tertiary)';
    }}
    onMouseLeave={(e) => {
      if (!danger) e.currentTarget.style.background = 'transparent';
    }}
  >
    {children}
  </button>
);

export default HighlightOverlay;
