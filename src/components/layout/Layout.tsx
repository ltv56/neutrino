import React, { useState, useEffect, useRef } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useLocation, useNavigate } from 'react-router-dom';
import TitleBar from './TitleBar';
import Sidebar from './Sidebar';
import CommandPalette from '@/components/ui/CommandPalette';
import DebugOverlay from '@/components/debug/DebugOverlay';
import { ROUTES, SEARCH_CONTEXTS } from '@/constants/routes';
import type { SidebarTab } from '@/constants/sidebar';
import { useEdgeDetection, useSidebarMode, useSessionsContext } from '@/hooks';
import { useToast } from '@/contexts/ToastContext';
import { documentService, alreadyInLibraryMessage } from '@/services';
import { SessionForm } from '@/components/sessions/SessionForm';
import SessionsPage from '@/pages/SessionsPage';
import WorkspacePage from '@/pages/WorkspacePage';

// Module-level unlisten function to prevent duplicate listener registration
// (persists across component mount/unmount cycles and HMR reloads)
let globalDragUnlisten: (() => void) | undefined;
let setupInProgress = false;

const Layout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { refetch: refetchSessions, selectSession, createSession, updateSession, sessions, currentSession } = useSessionsContext();
  const toast = useToast();

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [splitViewOpen, setSplitViewOpen] = useState(false);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  // Sidebar mode management
  const {
    sidebarMode,
    sidebarVisible,
    activeRibbonTab,
    handleTogglePin,
    handleRibbonClick,
    setSidebarVisible,
  } = useSidebarMode();

  // Edge detection with centralized timer management
  const { scheduleSidebarHide, cancelSidebarHide } = useEdgeDetection({
    sidebarMode,
    sidebarVisible,
    activeRibbonTab,
    setSidebarVisible,
  });

  // Ribbon icon hover handler
  const handleRibbonHover = (tab: SidebarTab) => {
    if (sidebarMode === 'floating' && activeRibbonTab === tab) {
      cancelSidebarHide();
    }
  };

  // Handlers that dispatch events to WorkspacePage
  const openDocumentTab = (documentId: string, title: string) => {
    window.dispatchEvent(new CustomEvent('workspace:open-document', {
      detail: { documentId, title }
    }));
  };

  const openNoteTab = (noteId: string, title?: string) => {
    window.dispatchEvent(new CustomEvent('workspace:open-note', {
      detail: { noteId, title }
    }));
  };

  const createNewNote = () => {
    window.dispatchEvent(new Event('workspace:create-note'));
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K on Mac, Ctrl+K on Windows/Linux - Command Palette
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
      }

      // ESC key - close what's open (priority order)
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (splitViewOpen) {
          setSplitViewOpen(false);
        } else if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [splitViewOpen, commandPaletteOpen]);

  // Listen for vault open request (from drag & drop)
  useEffect(() => {
    const handleVaultOpenRequest = () => {
      if (!isVaultOpen) {
        setIsVaultOpen(true);
      }
    };

    const handleCommandPaletteToggle = () => {
      setCommandPaletteOpen(prev => !prev);
    };

    window.addEventListener('vault:request-open', handleVaultOpenRequest);
    window.addEventListener('command-palette:toggle', handleCommandPaletteToggle);
    return () => {
      window.removeEventListener('vault:request-open', handleVaultOpenRequest);
      window.removeEventListener('command-palette:toggle', handleCommandPaletteToggle);
    };
  }, [isVaultOpen]);


  // Global Tauri drag & drop listener (handles file import + auto-open vault)
  useEffect(() => {
    // Prevent concurrent setup (handles React StrictMode double mount)
    if (setupInProgress) {
      return;
    }

    // Clean up any existing listener first (handles HMR)
    if (globalDragUnlisten) {
      globalDragUnlisten();
      globalDragUnlisten = undefined;
    }

    // Set flag synchronously before async operation
    setupInProgress = true;

    const handleFileDrop = async (paths: string[]) => {
      const pdfFiles = paths.filter(path => path.toLowerCase().endsWith('.pdf'));

      if (pdfFiles.length === 0) {
        toast.error('Please drop PDF files only');
        setIsDraggingFiles(false);
        return;
      }

      try {
        let imported = 0;
        for (const path of pdfFiles) {
          const outcome = await documentService.importPDF(path, undefined);
          if (outcome.created) imported += 1;
          else toast.info(alreadyInLibraryMessage(outcome));
        }
        if (imported > 0) {
          toast.success(`Imported ${imported} PDF${imported > 1 ? 's' : ''} successfully`);
        }

        // Dispatch event to reload vault documents
        window.dispatchEvent(new Event('vault:reload-documents'));
      } catch (error) {
        console.error('Failed to import PDFs:', error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        toast.error(`Failed to import: ${errorMessage}`);
      } finally {
        setIsDraggingFiles(false);
      }
    };

    const setupListener = async () => {
      try {
        // Register listener to enable drag & drop for external files
        const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload as {
            type: string;
            paths?: string[];
            position?: { x: number; y: number }
          };

          const hasFiles = payload.paths && payload.paths.length > 0;

          if (payload.type === 'enter' || payload.type === 'over') {
            if (hasFiles) {
              setIsDraggingFiles(true);
              if (!isVaultOpen) {
                setIsVaultOpen(true);
              }
            }
          } else if (payload.type === 'drop') {
            if (hasFiles && payload.paths) {
              handleFileDrop(payload.paths);
            }
            setIsDraggingFiles(false);
          } else if (payload.type === 'leave' || payload.type === 'cancel') {
            setIsDraggingFiles(false);
          }
        });

        // Store in module-level variable
        globalDragUnlisten = unlisten;
        setupInProgress = false;
      } catch (err) {
        console.error('[Layout] Failed to setup drag & drop listener:', err);
        setupInProgress = false;
      }
    };

    setupListener();

    return () => {
      // Don't reset setupInProgress here - let the next mount handle cleanup
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Empty deps - only setup once, handleFileDrop uses current state via closure

  // Get search prefix for command palette
  const searchPrefix = SEARCH_CONTEXTS[location.pathname]?.prefix || '';

  // Sidebar mouse enter handler (cancel hide timer)
  const handleSidebarEnter = () => {
    cancelSidebarHide();
  };

  // Sidebar mouse leave handler (floating mode only)
  const handleSidebarLeave = (e: React.MouseEvent) => {
    if (sidebarMode === 'floating') {
      scheduleSidebarHide();
    }
  };

  // Edge indicator click - show sidebar instantly
  const handleIndicatorClick = () => {
    setSidebarVisible(true);
    cancelSidebarHide();
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden" style={{
      backgroundColor: 'var(--bg-background)',
      color: 'var(--fg-primary)'
    }}>
      <TitleBar
        sidebarMode={sidebarMode}
        onToggleSidebarPin={handleTogglePin}
        onCreateSession={() => setShowSessionForm(true)}
      />
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar (includes Vault + Session panels) - Always visible */}
        <Sidebar
          mode={sidebarMode}
          isVisible={sidebarVisible}
          activeTab={activeRibbonTab}
          onTogglePin={handleTogglePin}
          onTabClick={handleRibbonClick}
          onTabHover={handleRibbonHover}
          onMouseEnter={handleSidebarEnter}
          onMouseLeave={handleSidebarLeave}
          onIndicatorClick={handleIndicatorClick}
          isVaultOpen={isVaultOpen}
          onToggleVault={() => setIsVaultOpen(!isVaultOpen)}
          onOpenDocument={openDocumentTab}
          onNoteSelect={openNoteTab}
          onCreateNote={createNewNote}
          isDraggingFiles={isDraggingFiles}
        />

        {/* Main Content Area */}
        <div
          className="flex-1 flex flex-col min-h-0"
          style={{
            margin: '8px 20px 8px 20px',
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          {location.pathname === ROUTES.SESSIONS ? (
            // Sessions Page
            <SessionsPage />
          ) : (
            // Workspace Page
            <WorkspacePage
              isVaultOpen={isVaultOpen}
              splitViewOpen={splitViewOpen}
              onSplitViewChange={setSplitViewOpen}
            />
          )}
        </div>
      </div>
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        initialPrefix={searchPrefix}
        currentSessionId={currentSession?.id}
        actions={{
          onCreateSession: () => setShowSessionForm(true),
          onCreateNote: createNewNote,
          onOpenSettings: () => toast.info('Settings page coming soon!'),
          onOpenDocument: openDocumentTab,
          onOpenNote: openNoteTab,
          onNavigateToSessions: () => navigate(ROUTES.SESSIONS),
        }}
      />

      {/* Session Form Modal */}
      <SessionForm
        isOpen={showSessionForm}
        onClose={() => setShowSessionForm(false)}
        onCreate={async (title, goal) => {
          const newSession = await createSession(title, goal);
          if (newSession) {
            selectSession(newSession);
            toast.success(`Session "${title}" created successfully`);
          }
          return newSession;
        }}
        onUpdate={updateSession}
      />

      {import.meta.env.DEV && <DebugOverlay />}
    </div>
  );
};

export default Layout;
