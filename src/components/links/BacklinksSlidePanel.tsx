import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import LinksPanel from './LinksPanel';
import ResearchQuestionsPanel from '../research/ResearchQuestionsPanel';
import CrossReferencesPanel from '../research/CrossReferencesPanel';

const MIN_CONTENT_WIDTH = 360;

interface BacklinksSlidePanelProps {
  isOpen: boolean;
  onClose: () => void;
  documentId?: string;
  // Takes its own column beside the content instead of covering it.
  docked?: boolean;
  onNoteSelect?: (noteId: string, title: string) => void;
  onDocumentSelect?: (documentId: string, title: string) => void;
}

const BacklinksSlidePanel: React.FC<BacklinksSlidePanelProps> = ({
  isOpen,
  onClose,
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

  // Track active entity type
  useEffect(() => {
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
  }, []);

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
        className={`${docked ? 'relative flex-shrink-0' : 'absolute right-0 top-0 z-50'} h-full select-none flex flex-col`}
        style={{
          width: `${width}px`,
          backgroundColor: 'var(--bg-secondary)',
          borderLeft: '1px solid var(--border)',
          boxShadow: docked ? undefined : '-8px 0 32px rgba(0, 0, 0, 0.3), -4px 0 16px rgba(0, 0, 0, 0.2)',
          animation: shouldAnimate && !docked ? 'slideInRight 0.3s ease-out' : undefined,
        }}
      >
        {/* Resize Handle */}
        <div
          className="absolute left-0 top-0 h-full w-1 cursor-col-resize transition-colors"
          onMouseDown={() => setIsResizing(true)}
          style={{
            zIndex: 100,
            backgroundColor: isResizing ? 'var(--fg-tertiary)' : 'transparent',
          }}
          onMouseEnter={(e) => {
            if (!isResizing) {
              e.currentTarget.style.backgroundColor = 'var(--border)';
            }
          }}
          onMouseLeave={(e) => {
            if (!isResizing) {
              e.currentTarget.style.backgroundColor = 'transparent';
            }
          }}
        />

        {/* Header */}
        <div
          className="flex items-center justify-between px-3 py-2 flex-shrink-0"
        >
          <h3 className="text-base font-semibold" style={{ color: 'var(--fg-primary)' }}>
            Links
          </h3>
          <button
            aria-label="Close links panel"
            onClick={onClose}
            className="p-1 rounded hover:bg-tertiary transition-colors"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {activeEntityType === 'note' && (
            <ResearchQuestionsPanel onNavigateToNote={onNoteSelect} />
          )}
          <CrossReferencesPanel
            documentId={documentId}
            onNavigateToDocument={onDocumentSelect}
            onNavigateToNote={onNoteSelect}
          />
          <LinksPanel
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

        @keyframes slideOutRight {
          from {
            transform: translateX(0);
          }
          to {
            transform: translateX(100%);
          }
        }
      `}</style>
    </>
  );
};

export default BacklinksSlidePanel;
