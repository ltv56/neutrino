import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';
import LinksPanel from './LinksPanel';
import ResearchQuestionsPanel from '../research/ResearchQuestionsPanel';
import CrossReferencesPanel from '../research/CrossReferencesPanel';

const MIN_CONTENT_WIDTH = 360;

interface BacklinksSlidePanelProps {
  isOpen: boolean;
  onClose: () => void;
  noteId?: string;
  documentId?: string;
  // Takes its own column beside the content instead of covering it.
  docked?: boolean;
  onNoteSelect?: (noteId: string, title: string) => void;
  onDocumentSelect?: (documentId: string, title: string) => void;
}

const BacklinksSlidePanel: React.FC<BacklinksSlidePanelProps> = ({
  isOpen,
  onClose,
  noteId,
  documentId,
  docked = false,
  onNoteSelect,
  onDocumentSelect,
}) => {
  const [width, setWidth] = React.useState(280); // Default width
  const [isResizing, setIsResizing] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const prevIsOpenRef = React.useRef(isOpen);
  const [shouldAnimate, setShouldAnimate] = React.useState(false);
  const [activeEntityType, setActiveEntityType] = React.useState<'note' | 'document' | null>(null);

  // Track active entity type (prefer explicit pane props so split view never shows the other pane's links)
  useEffect(() => {
    if (noteId) {
      setActiveEntityType('note');
      return;
    }
    if (documentId) {
      setActiveEntityType('document');
      return;
    }

    const handleNoteActivated = () => {
      setActiveEntityType('note');
    };

    const handleDocumentActivated = () => {
      setActiveEntityType('document');
    };

    const lastNoteEvent = window.__lastNoteActivated;
    const lastDocEvent = window.__lastDocumentActivated;

    if (lastNoteEvent) {
      setActiveEntityType('note');
    } else if (lastDocEvent) {
      setActiveEntityType('document');
    }

    window.addEventListener('note-activated', handleNoteActivated);
    window.addEventListener('document-activated', handleDocumentActivated);

    return () => {
      window.removeEventListener('note-activated', handleNoteActivated);
      window.removeEventListener('document-activated', handleDocumentActivated);
    };
  }, [noteId, documentId]);

  // Track open/close transitions for animation
  useEffect(() => {
    // Only animate when transitioning from closed to open
    if (!prevIsOpenRef.current && isOpen) {
      setShouldAnimate(true);
    } else {
      setShouldAnimate(false);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  // Resize handler
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Measured from the parent's right edge so a pane in a split view resizes correctly.
      const parentRight = panelRef.current?.parentElement?.getBoundingClientRect().right ?? window.innerWidth;
      const newWidth = parentRight - e.clientX;
      // Docked, the note keeps at least MIN_CONTENT_WIDTH.
      const parentWidth = panelRef.current?.parentElement?.getBoundingClientRect().width ?? Infinity;
      const maxWidth = docked ? Math.min(480, parentWidth - MIN_CONTENT_WIDTH) : 480;
      setWidth(Math.max(240, Math.min(maxWidth, newWidth))); // Min: 240px
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, docked]);

  if (!isOpen) {
    return null;
  }

  return (
    <>
      {/* Slide Panel */}
      <div
        ref={panelRef}
        // An inset rounded card like the sidebar, so it never looks cut into the pane edge.
        className={`${docked ? 'relative flex-shrink-0' : 'absolute z-50'} m-1.5 flex select-none flex-col rounded-lg`}
        style={{
          width: `${width}px`,
          height: 'calc(100% - 0.75rem)',
          ...(docked ? {} : { right: 0, top: 0 }),
          backgroundColor: 'var(--bg-primary)',
          border: '1px solid var(--border)',
          boxShadow: docked ? undefined : '0 8px 28px rgba(0, 0, 0, 0.3)',
          animation: shouldAnimate && !docked ? 'slideInRight 0.3s ease-out' : undefined,
        }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize links panel"
          className="group absolute -left-2 top-0 z-[100] flex h-full w-2 cursor-col-resize justify-center"
          onMouseDown={() => setIsResizing(true)}
        >
          <div
            className="h-full w-px transition-colors group-hover:bg-[var(--fg-tertiary)]"
            style={{ backgroundColor: isResizing ? 'var(--fg-tertiary)' : 'transparent' }}
          />
        </div>

        <div
          className="flex h-10 flex-shrink-0 items-center justify-between pl-3.5 pr-2"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Links
          </h3>
          <button
            type="button"
            aria-label="Close links panel"
            onClick={onClose}
            className={SIDEBAR_ICON_BUTTON_CLASS}
          >
            <X size={14} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto rounded-b-lg pt-1 pb-2">
          {activeEntityType === 'note' && (
            <ResearchQuestionsPanel onNavigateToNote={onNoteSelect} />
          )}
          <CrossReferencesPanel
            documentId={documentId}
            onNavigateToDocument={onDocumentSelect}
            onNavigateToNote={onNoteSelect}
          />
          <LinksPanel
            noteId={noteId}
            documentId={documentId}
            onNoteSelect={onNoteSelect}
            onDocumentSelect={onDocumentSelect}
          />
        </div>
      </div>

      <style>{`
        @keyframes slideInRight {
          from {
            transform: translateX(100%);
          }
          to {
            transform: translateX(0);
          }
        }
      `}</style>
    </>
  );
};

export default BacklinksSlidePanel;
