import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, MessageSquare, PanelRight, SquareDashedMousePointer } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { MIN_ZOOM, MAX_ZOOM, ZOOM_LEVELS } from '@/constants/pdfZoom';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useExitFade } from '@/lib/useExitFade';
import { stripButton } from './stripButton';

interface PDFToolbarProps {
  /** The left end: the Contents button of a PDF that has an outline. */
  start?: React.ReactNode;
  zoomMode: 'fit-page' | 'fit-width' | 'manual';
  manualZoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitPage: () => void;
  onFitWidth: () => void;
  onSetZoomLevel: (level: number) => void;
  isPickingArea: boolean;
  onTogglePickArea: () => void;
  isPanelOpen: boolean;
  onTogglePanel: () => void;
  /** The button that picks which highlights are shown. */
  highlightFilter: React.ReactNode;
  commentsOpen: boolean;
  commentCount: number;
  onToggleComments: () => void;
  currentPage: number;
  totalPages: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onGoToPage: (page: number) => void;
}

const pillIconButton = `w-6 h-6 grid place-items-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--fg-primary)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer ${FOCUS_RING_CLASS}`;
const menuItem = `w-full px-3 py-1.5 text-center hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`;

const PDFToolbar: React.FC<PDFToolbarProps> = ({
  start,
  zoomMode,
  manualZoom,
  onZoomIn,
  onZoomOut,
  onFitPage,
  onFitWidth,
  onSetZoomLevel,
  isPickingArea,
  onTogglePickArea,
  isPanelOpen,
  onTogglePanel,
  highlightFilter,
  commentsOpen,
  commentCount,
  onToggleComments,
  currentPage,
  totalPages,
  onPrevPage,
  onNextPage,
  onGoToPage,
}) => {
  const [isZoomDropdownOpen, setIsZoomDropdownOpen] = useState(false);
  const [pageDraft, setPageDraft] = useState(String(currentPage));
  const zoomDropdownRef = useRef<HTMLDivElement>(null);
  const zoomMenuExitRef = useExitFade<HTMLDivElement>();

  useEffect(() => {
    setPageDraft(String(currentPage));
  }, [currentPage]);

  const commitPageDraft = () => {
    const parsed = parseInt(pageDraft.trim(), 10);
    if (!isNaN(parsed) && totalPages > 0) {
      const clamped = Math.max(1, Math.min(totalPages, parsed));
      setPageDraft(String(clamped));
      if (clamped !== currentPage) onGoToPage(clamped);
    } else {
      setPageDraft(String(currentPage));
    }
  };

  useEffect(() => {
    if (!isZoomDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (zoomDropdownRef.current && !zoomDropdownRef.current.contains(event.target as Node)) {
        setIsZoomDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsZoomDropdownOpen(false);
    };
    window.document.addEventListener('mousedown', handleClickOutside);
    window.document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.document.removeEventListener('mousedown', handleClickOutside);
      window.document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isZoomDropdownOpen]);

  const zoomLabel =
    zoomMode === 'fit-page' ? 'Fit' : zoomMode === 'fit-width' ? 'Width' : `${Math.round(manualZoom * 100)}%`;

  // An inline 'transparent' would override the hover class of menuItem.
  const menuItemStyle = (active: boolean): React.CSSProperties | undefined =>
    active ? { backgroundColor: 'var(--bg-active)' } : undefined;

  return (
    <div className="@container shrink-0 select-none">
    {/* a narrow split keeps every button by giving up the space between them */}
    <div className="h-12 px-3 pb-1 grid grid-cols-[1fr_auto_1fr] items-center gap-2 @max-[500px]:gap-1 @max-[500px]:px-1.5">
      <div className="justify-self-start">{start}</div>

      <div
        className="justify-self-center flex items-center gap-1 h-8 px-2 rounded-full bg-secondary border border-[var(--border)] shadow-md"
      >
        <Tooltip content="Previous page (← or PageUp)" placement="top">
          <button
            type="button"
            aria-label="Previous page (← or PageUp)"
            onClick={onPrevPage}
            disabled={currentPage <= 1}
            className={pillIconButton}
          >
            <ChevronLeft size={15} strokeWidth={1.75} />
          </button>
        </Tooltip>

        <div className="flex items-center gap-1 px-0.5">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Current page"
            value={pageDraft}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setPageDraft(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={commitPageDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitPageDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setPageDraft(String(currentPage));
                e.currentTarget.blur();
              }
            }}
            className="w-8 h-5 text-center text-[11px] leading-none tabular-nums rounded border border-transparent bg-transparent text-[var(--fg-primary)] hover:bg-[var(--bg-tertiary)] focus:bg-[var(--bg-primary)] focus:border-[var(--border)] focus:outline-none transition-colors"
          />
          <span className="text-[11px] leading-none tabular-nums whitespace-nowrap text-[var(--fg-tertiary)]">/ {totalPages}</span>
        </div>

        <Tooltip content="Next page (→ or PageDown)" placement="top">
          <button
            type="button"
            aria-label="Next page (→ or PageDown)"
            onClick={onNextPage}
            disabled={currentPage >= totalPages}
            className={pillIconButton}
          >
            <ChevronRight size={15} strokeWidth={1.75} />
          </button>
        </Tooltip>

        <div className="w-px h-4 mx-0.5 bg-[var(--border)]" />

        <Tooltip content="Zoom out (Ctrl -)" placement="top">
          <button
            type="button"
            aria-label="Zoom out (Ctrl -)"
            onClick={onZoomOut}
            disabled={zoomMode === 'manual' && manualZoom <= MIN_ZOOM}
            className={pillIconButton}
          >
            <Minus size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>

        <div className="relative" ref={zoomDropdownRef}>
          <button
            type="button"
            aria-label="Zoom level"
            aria-haspopup="menu"
            aria-expanded={isZoomDropdownOpen}
            onClick={() => setIsZoomDropdownOpen(!isZoomDropdownOpen)}
            className={`min-w-12 h-5 px-2 text-center text-[11px] tabular-nums rounded text-[var(--fg-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer flex items-center justify-center ${FOCUS_RING_CLASS}`}
          >
            {zoomLabel}
          </button>

          {isZoomDropdownOpen && (
            <div
              ref={zoomMenuExitRef}
              role="menu"
              className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 rounded-md shadow-lg motion-popover origin-bottom"
              style={{
                // Above the highlight hover toolbar (999) and comment cards (1000) in the page area.
                zIndex: 1100,
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                minWidth: '112px',
              }}
            >
              <div className="py-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onFitPage();
                    setIsZoomDropdownOpen(false);
                  }}
                  className={menuItem}
                  style={menuItemStyle(zoomMode === 'fit-page')}
                >
                  <span className="text-[11px]" style={{ color: 'var(--fg-primary)' }}>Fit Page</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onFitWidth();
                    setIsZoomDropdownOpen(false);
                  }}
                  className={menuItem}
                  style={menuItemStyle(zoomMode === 'fit-width')}
                >
                  <span className="text-[11px]" style={{ color: 'var(--fg-primary)' }}>Fit Width</span>
                </button>

                <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />

                {ZOOM_LEVELS.map((level) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={level}
                    onClick={() => {
                      onSetZoomLevel(level);
                      setIsZoomDropdownOpen(false);
                    }}
                    className={menuItem}
                    style={menuItemStyle(zoomMode === 'manual' && manualZoom === level)}
                  >
                    <span className="text-[11px]" style={{ color: 'var(--fg-primary)' }}>{Math.round(level * 100)}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <Tooltip content="Zoom in (Ctrl +)" placement="top">
          <button
            type="button"
            aria-label="Zoom in (Ctrl +)"
            onClick={onZoomIn}
            disabled={zoomMode === 'manual' && manualZoom >= MAX_ZOOM}
            className={pillIconButton}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
      </div>

      <div className="justify-self-end flex items-center gap-1 @max-[500px]:gap-0">
        <Tooltip content="Capture a figure (Alt + drag)" placement="top">
          <button
            type="button"
            aria-label="Capture a figure (Alt + drag)"
            aria-pressed={isPickingArea}
            onClick={onTogglePickArea}
            className={`${stripButton} inline-flex items-center ${isPickingArea ? 'bg-[var(--bg-active)]' : ''}`}
            style={{ color: isPickingArea ? 'var(--info-text)' : 'var(--fg-secondary)' }}
          >
            <SquareDashedMousePointer size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
        {highlightFilter}
        <Tooltip content={commentsOpen ? 'Hide comments' : 'Show comments'} placement="top">
          <button
            type="button"
            aria-label={commentsOpen ? 'Hide comments' : 'Show comments'}
            aria-pressed={commentsOpen}
            onClick={onToggleComments}
            className={`${stripButton} inline-flex items-center gap-1.5 ${commentsOpen ? 'bg-[var(--bg-active)]' : ''}`}
            style={{ color: commentsOpen ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
          >
            <MessageSquare size={13} strokeWidth={1.75} style={{ color: commentsOpen ? 'var(--info-text)' : 'currentColor' }} />
            {/* keyed so a page change fades the new number in */}
            {commentCount > 0 && <span key={commentCount} className="tabular-nums motion-count">{commentCount}</span>}
          </button>
        </Tooltip>

        <Tooltip content={isPanelOpen ? 'Hide side panel' : 'Highlights, note and links'} placement="top">
          <button
            type="button"
            aria-label={isPanelOpen ? 'Hide side panel' : 'Highlights, note and links'}
            aria-pressed={isPanelOpen}
            onClick={onTogglePanel}
            className={`${stripButton} inline-flex items-center ${isPanelOpen ? 'bg-[var(--bg-active)]' : ''}`}
            style={{ color: isPanelOpen ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
          >
            <PanelRight size={14} strokeWidth={1.75} />
          </button>
        </Tooltip>
      </div>
    </div>
    </div>
  );
};

export default PDFToolbar;
