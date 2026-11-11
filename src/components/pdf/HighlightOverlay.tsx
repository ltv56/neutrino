import React, { useEffect, useRef, useState } from 'react';
import type { Highlight } from '@/types';
import { DEFAULT_HIGHLIGHT_COLOR, displayHighlightColor } from '@/constants/highlight';
import { normalizeHighlightRects, pointInRects, type Rect } from '@/lib/highlightGeometry';
import { Pencil, Link2, FileText, Trash2 } from 'lucide-react';

interface HighlightOverlayProps {
  highlights: Highlight[];
  canvasWidth: number;
  canvasHeight: number;
  currentScale: number; // Current viewport scale for coordinate conversion
  toolMode: 'select' | 'highlight'; // Current tool mode affects pointer events
  onHighlightClick?: (highlight: Highlight) => void;
  onHighlightDelete?: (highlight: Highlight) => void;
}

const CANVAS_OFFSET = 16; // canvas is centered with 16px padding in the viewer
const HIGHLIGHT_OPACITY = 0.38;
const TOOLBAR_HEIGHT = 26;
const CONFIRM_MS = 3000;
const MARKER_R = 8;
const HOVER_PAD = 3;
const LEAVE_DELAY_MS = 120;

function pdfRects(highlight: Highlight): Rect[] {
  const p = highlight.position_data;
  const raw = p.rects || [{ x: p.x!, y: p.y!, width: p.width!, height: p.height! }];
  return normalizeHighlightRects(raw);
}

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
}) => {
  const [hoveredHighlight, setHoveredHighlight] = useState<Highlight | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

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

    const onMove = (e: MouseEvent) => {
      if (e.buttons !== 0) return;
      if ((e.target as Element).closest('[role="toolbar"]')) return;
      const box = host.getBoundingClientRect();
      const point = { x: e.clientX - box.left - CANVAS_OFFSET, y: e.clientY - box.top };
      const hit = highlights.find((h) => pointInRects(point, scaled(pdfRects(h)), HOVER_PAD));
      if (hit) handleMouseEnter(hit);
      else if (hoveredIdRef.current) handleMouseLeave();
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
    host.addEventListener('mouseleave', handleMouseLeave);
    return () => {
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
          const color = displayHighlightColor(highlight.metadata?.color || DEFAULT_HIGHLIGHT_COLOR);
          const hasNote = Boolean(highlight.note);
          const hasLinkedNote = Boolean(highlight.linked_note_id);
          const canvasRects = scaled(pdfRects(highlight));

          return (
            <g key={highlight.id}>
              {/* Opacity on the group: one highlight never darkens against itself */}
              <g opacity={HIGHLIGHT_OPACITY} style={{ mixBlendMode: 'multiply' }}>
                {canvasRects.map((rect, idx) => (
                  <rect
                    key={`${highlight.id}-${idx}`}
                    x={rect.x}
                    y={rect.y}
                    width={rect.width}
                    height={rect.height}
                    rx={2}
                    fill={color}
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

              {/* Markers live in the right margin, in line with the last line, so they never cover text */}
              {[hasLinkedNote && 'link', hasNote && 'note']
                .filter(Boolean)
                .map((kind, i) => {
                  const last = canvasRects[canvasRects.length - 1];
                  const cx = canvasWidth - MARKER_R - 6;
                  const cy = last.y + last.height / 2 + i * (MARKER_R * 2 + 3);
                  const isLink = kind === 'link';
                  return (
                    <g key={kind as string}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={MARKER_R}
                        fill={isLink ? 'var(--accent)' : 'var(--bg-secondary)'}
                        stroke={isLink ? 'none' : 'var(--accent)'}
                        strokeWidth="1.5"
                      />
                      <foreignObject
                        x={cx - 6}
                        y={cy - 6}
                        width="12"
                        height="12"
                        style={{ pointerEvents: 'none' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' }}>
                          {isLink ? (
                            <Link2 size={10} color="white" strokeWidth={2.25} />
                          ) : (
                            <FileText size={10} style={{ color: 'var(--accent)' }} strokeWidth={2.25} />
                          )}
                        </div>
                      </foreignObject>
                    </g>
                  );
                })}
            </g>
          );
        })}
      </svg>

      {hoveredHighlight && (() => {
        const rects = scaled(pdfRects(hoveredHighlight));
        const first = rects[0];
        const last = rects[rects.length - 1];
        const maxX = Math.max(...rects.map((r) => r.x + r.width));
        const armed = confirmingId === hoveredHighlight.id;
        const notePreview = hoveredHighlight.note
          ? hoveredHighlight.note.length > 150
            ? `${hoveredHighlight.note.slice(0, 150)}...`
            : hoveredHighlight.note
          : null;

        return (
          <>
            <div
              role="toolbar"
              aria-label="Highlight actions"
              onMouseEnter={() => handleMouseEnter(hoveredHighlight)}
              onMouseLeave={handleMouseLeave}
              style={{
                position: 'absolute',
                left: `${CANVAS_OFFSET + first.x}px`,
                top: `${Math.max(0, first.y - TOOLBAR_HEIGHT - 2)}px`,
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

            {notePreview && (
              <div
                style={{
                  position: 'absolute',
                  left: `${CANVAS_OFFSET + maxX + 12}px`,
                  top: `${last.y + last.height / 2 - 24}px`,
                  width: '280px',
                  padding: '10px 12px',
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
                  color: 'var(--fg-primary)',
                  fontSize: '13px',
                  lineHeight: '1.6',
                  pointerEvents: 'none',
                  zIndex: 998,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {notePreview}
              </div>
            )}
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
