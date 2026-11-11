import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Link2, Highlighter, MousePointer2 } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { MIN_ZOOM, MAX_ZOOM, ZOOM_LEVELS } from '@/constants/pdfZoom';

interface PDFToolbarProps {
  zoomMode: 'fit-page' | 'fit-width' | 'manual';
  manualZoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitPage: () => void;
  onFitWidth: () => void;
  onSetZoomLevel: (level: number) => void;
  toolMode: 'select' | 'highlight';
  onToggleTool: () => void;
  isBacklinksOpen: boolean;
  onToggleBacklinks: () => void;
  currentPage: number;
  totalPages: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onGoToPage: (page: number) => void;
}

const iconButton =
  'p-1 rounded-full hover:bg-primary/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer';
const menuItem = 'w-full px-3 py-1.5 text-center hover:bg-[var(--bg-active)] transition-colors';

const PDFToolbar: React.FC<PDFToolbarProps> = ({
  zoomMode,
  manualZoom,
  onZoomIn,
  onZoomOut,
  onFitPage,
  onFitWidth,
  onSetZoomLevel,
  toolMode,
  onToggleTool,
  isBacklinksOpen,
  onToggleBacklinks,
  currentPage,
  totalPages,
  onPrevPage,
  onNextPage,
  onGoToPage,
}) => {
  const [isZoomDropdownOpen, setIsZoomDropdownOpen] = useState(false);
  const zoomDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isZoomDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (zoomDropdownRef.current && !zoomDropdownRef.current.contains(event.target as Node)) {
        setIsZoomDropdownOpen(false);
      }
    };
    window.document.addEventListener('mousedown', handleClickOutside);
    return () => window.document.removeEventListener('mousedown', handleClickOutside);
  }, [isZoomDropdownOpen]);

  const zoomLabel =
    zoomMode === 'fit-page' ? 'Fit' : zoomMode === 'fit-width' ? 'Width' : `${Math.round(manualZoom * 100)}%`;

  const menuItemStyle = (active: boolean): React.CSSProperties => ({
    backgroundColor: active ? 'var(--bg-active)' : 'transparent',
  });

  return (
    <div className="absolute bottom-0 left-0 right-0 flex justify-center p-3 pointer-events-none">
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full shadow-lg bg-secondary border border-[var(--border)] z-10 pointer-events-auto">
        <Tooltip content="Zoom out (Ctrl -)">
          <button
            onClick={onZoomOut}
            disabled={zoomMode === 'manual' && manualZoom <= MIN_ZOOM}
            className={iconButton}
          >
            <ZoomOut size={16} />
          </button>
        </Tooltip>

        <div className="relative" ref={zoomDropdownRef}>
          <button
            onClick={() => setIsZoomDropdownOpen(!isZoomDropdownOpen)}
            className="w-20 h-6 text-center text-[11px] border rounded bg-background text-foreground border-border hover:bg-tertiary transition-colors cursor-pointer flex items-center justify-center"
          >
            {zoomLabel}
          </button>

          {isZoomDropdownOpen && (
            <div
              className="absolute bottom-full left-0 mb-2 rounded shadow-lg z-50"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                minWidth: '120px',
              }}
            >
              <div className="py-1">
                <button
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

        <Tooltip content="Zoom in (Ctrl +)">
          <button
            onClick={onZoomIn}
            disabled={zoomMode === 'manual' && manualZoom >= MAX_ZOOM}
            className={iconButton}
          >
            <ZoomIn size={16} />
          </button>
        </Tooltip>

        <div className="w-px h-5 bg-border" />

        <Tooltip content={toolMode === 'select' ? 'Select text (H)' : 'Highlight mode (H)'} placement="top">
          <button
            onClick={onToggleTool}
            className="p-1 rounded-full hover:bg-primary/10 transition-colors cursor-pointer"
            style={{ color: toolMode === 'highlight' ? 'var(--accent)' : 'var(--fg-secondary)' }}
          >
            {toolMode === 'select' ? <MousePointer2 size={16} /> : <Highlighter size={16} />}
          </button>
        </Tooltip>

        <Tooltip content="Backlinks" placement="top">
          <button
            onClick={onToggleBacklinks}
            className="p-1 rounded-full hover:bg-primary/10 transition-colors cursor-pointer"
            style={{ color: isBacklinksOpen ? 'var(--accent)' : 'var(--fg-secondary)' }}
          >
            <Link2 size={16} />
          </button>
        </Tooltip>

        <div className="w-px h-5 bg-border" />

        <Tooltip content="Previous page (← or PageUp)">
          <button onClick={onPrevPage} disabled={currentPage <= 1} className={iconButton}>
            <ChevronLeft size={18} />
          </button>
        </Tooltip>

        <div className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            max={totalPages}
            value={currentPage}
            onChange={(e) => {
              const page = parseInt(e.target.value);
              if (!isNaN(page)) onGoToPage(page);
            }}
            className="w-10 h-6 mb-0.5 text-center text-[11px] border rounded bg-background text-foreground border-border focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <span className="text-[11px] text-muted-foreground">/ {totalPages}</span>
        </div>

        <Tooltip content="Next page (→ or PageDown)">
          <button onClick={onNextPage} disabled={currentPage >= totalPages} className={iconButton}>
            <ChevronRight size={18} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};

export default PDFToolbar;
