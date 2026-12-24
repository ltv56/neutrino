import React, { useState, useEffect, useRef } from 'react';
import EdgeIndicator from './sidebar/EdgeIndicator';
import SidebarBackdrop from './sidebar/SidebarBackdrop';
import SidebarPanel from './sidebar/SidebarPanel';
import SidebarFooter from './sidebar/SidebarFooter';
import { useSidebarAnimation } from '@/hooks';
import { useSessionsContext } from '@/hooks';
import { SessionForm } from '@/components/sessions/SessionForm';
import type { ResearchSession } from '@/types';

interface SidebarProps {
  mode: 'floating' | 'pinned';
  isVisible: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: (e: React.MouseEvent) => void;
  onIndicatorClick?: () => void;
  onOpenDocument?: (documentId: string, title: string) => void;
  onNoteSelect?: (noteId: string, title: string) => void;
}

const Sidebar: React.FC<SidebarProps> = ({
  mode,
  isVisible,
  onMouseEnter,
  onMouseLeave,
  onIndicatorClick,
  onOpenDocument,
  onNoteSelect,
}) => {
  const isFloating = mode === 'floating';
  const showBackdrop = isFloating && isVisible;

  const containerRef = useRef<HTMLElement>(null);
  const focusOnOpenRef = useRef(false);

  // Session management
  const { createSession, updateSession, selectSession } = useSessionsContext();
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [editingSession, setEditingSession] = useState<ResearchSession | null>(null);

  // Handle sidebar animation state
  const { animationClass, shouldRender } = useSidebarAnimation({
    isVisible,
    isFloating,
  });

  // Opened with the keyboard: move focus in once the container exists.
  useEffect(() => {
    if (shouldRender && focusOnOpenRef.current) {
      focusOnOpenRef.current = false;
      containerRef.current?.focus({ preventScroll: true });
    }
  }, [shouldRender]);

  return (
    <>
      {/* Edge indicator (floating mode only) */}
      {isFloating && !shouldRender && (
        <EdgeIndicator
          onIndicatorClick={(viaKeyboard) => {
            focusOnOpenRef.current = viaKeyboard;
            onIndicatorClick?.();
          }}
        />
      )}

      {/* Backdrop (floating mode only) */}
      {showBackdrop && <SidebarBackdrop onClick={(e) => onMouseLeave?.(e)} />}

      {/* Session Form Modal - Portal renders to document.body */}
      <SessionForm
        isOpen={showSessionForm}
        onClose={() => {
          setShowSessionForm(false);
          setEditingSession(null);
        }}
        onCreate={async (title, goal) => {
          const newSession = await createSession(title, goal);
          if (newSession) {
            selectSession(newSession);
          }
          return newSession;
        }}
        onUpdate={updateSession}
        editSession={editingSession}
      />

      {/* Sidebar Container */}
      {(isFloating ? shouldRender : true) && (
        <aside
          ref={containerRef}
          tabIndex={-1}
          aria-label="Sidebar"
          data-sidebar="true"
          className={`outline-none ${isFloating ? 'fixed' : 'relative'} ${isFloating ? animationClass : ''}`}
          style={{
            ...(isFloating ? {
              left: '6px',
              top: 'calc(var(--titlebar-height) + 6px)',
              height: 'calc(100vh - var(--titlebar-height) - 12px)',
              zIndex: 100,
            } : {
              height: '100%',
            }),
          }}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        >
          <div
            className="flex"
            style={{
              height: '100%',
              width: 'var(--sidebar-width)',
              // floating: the inner card paints its own bg, so no bg shows at the rounded corners
              backgroundColor: isFloating ? 'transparent' : 'var(--bg-background)',
              border: 'none',
              borderRadius: isFloating ? '8px' : '0',
              boxShadow: isFloating ? '0 8px 32px rgba(0, 0, 0, 0.25)' : 'none',
              overflow: 'hidden',
              // The width is constant and the border never changes, so only the card look eases between pinned and floating
              transition: animationClass ? 'none' : 'border-radius 0.5s ease, box-shadow 0.5s ease',
              // GPU acceleration to prevent flicker
              transform: 'translateZ(0)',
              willChange: isFloating && isVisible ? 'transform, opacity' : 'auto',
            }}
          >
            {/* Unified Card: Session list + Library + Footer */}
            <div
              className='flex flex-col flex-1 min-h-0'
              style={{
                margin: isFloating ? '0' : '8px 0 8px 8px',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-light)',
                overflow: 'hidden',
                minWidth: 0,
              }}
            >
              <SidebarPanel onNoteSelect={onNoteSelect} onDocumentSelect={onOpenDocument} />

              <SidebarFooter
                onOpenInbox={() => window.dispatchEvent(new Event('workspace:open-inbox'))}
                onOpenLibrary={() => window.dispatchEvent(new Event('workspace:open-library'))}
                onOpenTrash={() => window.dispatchEvent(new Event('workspace:open-trash'))}
              />
            </div>
          </div>
        </aside>
      )}
    </>
  );
};

export default Sidebar;
