import React, { useEffect, useRef, useState } from 'react';
import type { Highlight } from '@/types';
import { DEFAULT_HIGHLIGHT_COLOR, displayHighlightColor } from '@/constants/highlight';
import { anchorRects, scaleRects, type Rect } from '@/lib/highlightGeometry';
import { anchorLanes, hitsAt, overlapGroups } from '@/lib/anchorLanes';
import { markerSpot, mergeNearbyMarkers, type MarkerGroup } from '@/lib/commentMarker';
import { hasComment, isCommentOnly, isFigure } from '@/lib/comments';
import type { Pulse } from '@/hooks/useHighlights';
import { Pencil, Link2, MessageSquare, Ellipsis, Trash } from 'lucide-react';
import AnchoredMenu from '@/components/layout/sidebar/AnchoredMenu';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import HighlightColorRow from './HighlightColorRow';

interface HighlightOverlayProps {
  highlights: Highlight[];
  canvasWidth: number;
  canvasHeight: number;
  currentScale: number; // Current viewport scale for coordinate conversion
  onHighlightClick?: (highlight: Highlight) => void;
  onHighlightDelete?: (highlight: Highlight) => void;
  onHighlightColor: (highlight: Highlight, color: string) => void;
  /** Made in another session and drawn lighter. */
  fadedIds?: ReadonlySet<string>;
  /** The other session a highlight was made in. */
  sourceOf?: (highlight: Highlight) => string | undefined;
  onAnchorActivate?: (highlight: Highlight) => void; // marker or commented text clicked
  activeId?: string | null; // its comment card is open: draw the anchor stronger
  anchorPulse?: Pulse; // its card was clicked: flash the anchor
}

const CANVAS_OFFSET = 16; // canvas is centered with 16px padding in the viewer
const HIGHLIGHT_OPACITY = 0.38;
const ACTIVE_HIGHLIGHT_OPACITY = 0.75;
const FADED_HIGHLIGHT_OPACITY = 0.16;
const TOOLBAR_HEIGHT = 26;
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
  onHighlightClick,
  onHighlightDelete,
  onHighlightColor,
  fadedIds,
  sourceOf,
  onAnchorActivate,
  activeId,
  anchorPulse,
}) => {
  const [hoveredHighlight, setHoveredHighlight] = useState<Highlight | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const menuAnchorRef = useRef<HTMLElement | null>(null);
  menuAnchorRef.current = menuAnchor;
  const svgRef = useRef<SVGSVGElement>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // Highlights with a comment get their Edit/More beside the margin marker, plain ones above the text
  const [hoverFromMarker, setHoverFromMarker] = useState(false);
  const latest = useRef({ activeId, onAnchorActivate });
  latest.current = { activeId, onAnchorActivate };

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
    if (menuAnchorRef.current || hoverTimeoutRef.current) return;
    hoverTimeoutRef.current = setTimeout(() => {
      hoverTimeoutRef.current = null;
      if (!menuAnchorRef.current) setHover(null);
    }, LEAVE_DELAY_MS);
  };

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  const scaled = (rects: Rect[]): Rect[] => scaleRects(rects, currentScale);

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
      if (e.buttons !== 0 || menuAnchorRef.current) return;
      // the margin marker is outside every highlight rect; treating it as empty page would hide its toolbar
      if ((e.target as Element).closest('[role="toolbar"],[role="menu"],[data-marker]')) return;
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
      if (e.defaultPrevented) return; // a link of the PDF took it
      if ((e.target as Element).closest('[role="toolbar"],[role="menu"],[data-comment-card]')) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const ids = hitsAt(pointOf(e), shapes.filter((s) => hasComment(byId.get(s.id)!)), HOVER_PAD);
      if (ids.length === 0) return;
      const at = ids.indexOf(latest.current.activeId ?? '');
      latest.current.onAnchorActivate?.(byId.get(ids[(at + 1) % ids.length])!);
    };
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element).closest('[role="toolbar"],[role="menu"]')) return;
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
        hoverTimeoutRef.current = null;
      }
      setMenuAnchor(null);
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
      .filter((h) => isCommentOnly(h) && !isFigure(h))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((h) => ({ id: h.id, rects: scaled(pdfRects(h)) }))
  );

  // One margin marker per cluster of overlapping comments, placed by its first member
  const byId = new Map(highlights.map((h) => [h.id, h]));
  const commentShapes = highlights
    .filter(hasComment)
    .sort((x, y) => x.created_at.localeCompare(y.created_at))
    .map((h) => ({ id: h.id, rects: scaled(pdfRects(h)) }));
  const shapeById = new Map(commentShapes.map((sh) => [sh.id, sh]));
  const markers = mergeNearbyMarkers(
    overlapGroups(commentShapes).map((ids): MarkerGroup => {
      const spot = markerSpot(shapeById.get(ids[0])!.rects, canvasWidth);
      return { ids, side: spot.side, y: spot.y };
    }),
    MARKER_H + 4
  );
  const markerCx = (side: MarkerGroup['side']): number =>
    side === 'left' ? MARKER_W / 2 + 6 : canvasWidth - MARKER_W / 2 - 6;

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
          // Blend with the page canvas, not just inside the svg, so a full-opacity flash never hides the text
          mixBlendMode: 'multiply',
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

          if (isFigure(highlight)) {
            const [box] = canvasRects;
            return (
              <rect
                key={highlight.id}
                {...box}
                rx={3}
                fill="var(--info)"
                fillOpacity={flashing ? 0.35 : 0}
                stroke="var(--info)"
                strokeWidth={flashing || highlight.id === activeId ? 2.5 : 1.5}
                style={{ transition: 'fill-opacity 150ms' }}
              />
            );
          }

          return (
            <g key={highlight.id}>
              {/* Opacity on the group: one highlight never darkens against itself */}
              <g
                opacity={
                  flashing
                    ? 1
                    : highlight.id === activeId
                      ? ACTIVE_HIGHLIGHT_OPACITY
                      : fadedIds?.has(highlight.id)
                        ? FADED_HIGHLIGHT_OPACITY
                        : HIGHLIGHT_OPACITY
                }
                style={{ transition: 'opacity 150ms' }}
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

        {markers.map(({ ids, side, y: cy }) => {
          const members = ids.map((id) => byId.get(id)!);
          const cx = markerCx(side);
          const activeAt = ids.indexOf(activeId ?? '');
          const isActive = activeAt !== -1;
          const next = byId.get(ids[(activeAt + 1) % ids.length])!;
          const linkOnly = members.length === 1 && !members[0].note && !isCommentOnly(members[0]);
          const Icon = linkOnly ? Link2 : MessageSquare;
          return (
            <g key={ids.join('-')} opacity={isActive ? 1 : 0.85}>
              <rect
                data-marker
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
        if (!first) return null;
        const found = markers.find((m) => m.ids.includes(hoveredHighlight.id));
        const marker = found ? { side: found.side, cx: markerCx(found.side), cy: found.y } : null;
        const source = sourceOf?.(hoveredHighlight);
        // Edit/More sit on the page side of the marker
        const placement: React.CSSProperties = marker
          ? marker.side === 'left'
            ? {
                left: `${CANVAS_OFFSET + marker.cx + MARKER_W / 2 + 6}px`,
                top: `${marker.cy - TOOLBAR_HEIGHT / 2}px`,
              }
            : {
                left: `${CANVAS_OFFSET + marker.cx - MARKER_W / 2 - 6}px`,
                top: `${marker.cy - TOOLBAR_HEIGHT / 2}px`,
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
              {source && (
                <span className="max-w-[160px] truncate pl-1.5 pr-0.5 text-[11px]" style={{ color: 'var(--fg-tertiary)' }}>
                  {source}
                </span>
              )}
              <ToolbarButton
                label="Edit note"
                onClick={() => {
                  setMenuAnchor(null);
                  onHighlightClick?.(hoveredHighlight);
                }}
              >
                <Pencil size={13} strokeWidth={1.75} />
              </ToolbarButton>
              <ToolbarButton
                label="More actions"
                hasPopup
                expanded={menuAnchor !== null}
                onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
              >
                <Ellipsis size={13} strokeWidth={1.75} />
              </ToolbarButton>
            </div>
            {menuAnchor && (
              <AnchoredMenu
                anchor={menuAnchor}
                align="start"
                side="above"
                onClose={() => {
                  setMenuAnchor(null);
                  setHover(null);
                }}
              >
                <HighlightColorRow
                  highlight={hoveredHighlight}
                  onPick={(color) => {
                    const target = hoveredHighlight;
                    setMenuAnchor(null);
                    setHover(null);
                    onHighlightColor(target, color);
                  }}
                />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = hoveredHighlight;
                    setMenuAnchor(null);
                    setHover(null);
                    onHighlightDelete?.(target);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 whitespace-nowrap ${FOCUS_RING_CLASS}`}
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash size={13} strokeWidth={1.75} />
                  <span>{isFigure(hoveredHighlight) ? 'Remove figure' : 'Delete highlight'}</span>
                </button>
              </AnchoredMenu>
            )}
          </>
        );
      })()}
    </>
  );
};

interface ToolbarButtonProps {
  label: string;
  hasPopup?: boolean;
  expanded?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({ label, hasPopup, expanded, onClick, children }) => (
  <button
    type="button"
    data-tooltip={label}
    aria-label={label}
    aria-haspopup={hasPopup ? 'menu' : undefined}
    aria-expanded={hasPopup ? expanded : undefined}
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      height: '22px',
      padding: '0 6px',
      border: 'none',
      borderRadius: '4px',
      background: 'transparent',
      color: 'var(--fg-secondary)',
      cursor: 'pointer',
    }}
    onMouseEnter={(e) => {
      e.currentTarget.style.background = 'var(--bg-tertiary)';
    }}
    onMouseLeave={(e) => {
      e.currentTarget.style.background = 'transparent';
    }}
  >
    {children}
  </button>
);

export default HighlightOverlay;
