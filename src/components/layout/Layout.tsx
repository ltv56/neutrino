import React, { useState, useEffect, useRef } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { listen } from '@tauri-apps/api/event';
import { useLocation } from 'react-router-dom';
import TitleBar from './TitleBar';
import Sidebar from './Sidebar';
import CommandPalette from '@/components/ui/CommandPalette';
import DebugOverlay from '@/components/debug/DebugOverlay';
import LinkPeek from '@/components/peek/LinkPeek';
import PeekHost from '@/components/peek/PeekHost';
import { SEARCH_CONTEXTS } from '@/constants/routes';
import { useEdgeDetection, useSidebarMode, useSessionsContext, useImportPdf } from '@/hooks';
import { isSidebarInputFocused } from '@/hooks/useEdgeDetection';
import { useToast } from '@/contexts/ToastContext';
import { takeSavedToast } from '@/lib/reloadToast';
import { documentService } from '@/services';
import { SessionForm } from '@/components/sessions/SessionForm';
import { SettingsModal } from '@/components/settings/SettingsModal';
import { DropTargetOverlay } from './DropTargetOverlay';
import TrashedImportDialog from '@/components/library/TrashedImportDialog';
import {
  filterPdfPaths,
  resolveDropTarget,
  summarizeDropOutcomes,
  type DropTarget,
  type DropImportOutcome,
} from '@/lib/dropImport';
import WorkspacePage from '@/pages/WorkspacePage';
import { readMissingPaperFacts } from '@/services/pdfIndexing';
import { trashService } from '@/services/trash';

// Module-level unlisten function to prevent duplicate listener registration
// (persists across component mount/unmount cycles and HMR reloads)
let globalDragUnlisten: (() => void) | undefined;
let setupInProgress = false;

const Layout: React.FC = () => {
  const location = useLocation();
  const { selectSession, createSession, updateSession, currentSession, refetch: refetchSessions } = useSessionsContext();
  const toast = useToast();
  const importPdf = useImportPdf();

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [splitViewOpen, setSplitViewOpen] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTarget>('session');
  const currentSessionRef = useRef(currentSession);
  const dropTargetRef = useRef<DropTarget>('session');
  const draggingExternalRef = useRef(false);
  const libraryZoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = takeSavedToast();
    if (saved) toast.success(saved, 8000);
    // once, right after a reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // After the start, when the app has nothing else to do
    const idle = window.requestIdleCallback(() => void readMissingPaperFacts());
    return () => window.cancelIdleCallback(idle);
  }, []);

  useEffect(() => {
    currentSessionRef.current = currentSession;
  }, [currentSession]);

  // Sidebar mode management
  const {
    sidebarMode,
    sidebarVisible,
    handleTogglePin,
    setSidebarVisible,
  } = useSidebarMode();

  // Edge detection with centralized timer management
  const { scheduleSidebarHide, cancelSidebarHide } = useEdgeDetection({
    sidebarMode,
    sidebarVisible,
    setSidebarVisible,
  });

  // Handlers that dispatch events to WorkspacePage
  const openDocumentTab = (documentId: string, title: string, page?: number) => {
    window.dispatchEvent(new CustomEvent('workspace:open-document', {
      detail: { documentId, title, page }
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

      // Ctrl+B is bold in the editor, so the sidebar uses Ctrl+\.
      if ((e.metaKey || e.ctrlKey) && e.code === 'Backslash') {
        e.preventDefault();
        handleTogglePin();
      }

      // AltGr arrives as Ctrl+Alt, so Alt is excluded.
      const plainMod = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
      const key = e.key.toLowerCase();
      if (plainMod && key === ',') {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      }

      if (plainMod && (key === 'n' || key === 'o')) {
        e.preventDefault();
        if (e.repeat || commandPaletteOpen || document.querySelector('[aria-modal="true"]') !== null) return;
        if (key === 'n') window.dispatchEvent(new Event('workspace:create-note'));
        else void importPdf();
      }

      // ESC key - close what's open (priority order: modal owns Esc, then palette, then floating sidebar; never the split, which holds what is being read)
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (document.querySelector('[aria-modal="true"]') !== null) {
          return;
        }
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (
          sidebarMode === 'floating' &&
          sidebarVisible &&
          !isSidebarInputFocused()
        ) {
          setSidebarVisible(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [commandPaletteOpen, sidebarMode, sidebarVisible, setSidebarVisible, handleTogglePin, importPdf]);

  const refetchSessionsRef = useRef(refetchSessions);
  refetchSessionsRef.current = refetchSessions;

  useEffect(() => {
    const handleCommandPaletteToggle = () => {
      setCommandPaletteOpen(prev => !prev);
    };

    const handleOpenSettings = () => setSettingsOpen(true);

    window.addEventListener('command-palette:toggle', handleCommandPaletteToggle);
    window.addEventListener('workspace:open-settings', handleOpenSettings);

    const listeners = [
      listen<{ noteId: string; sessionId: string }>('floating-note-saved', (event) => {
        window.dispatchEvent(new CustomEvent('note-created', { detail: { noteId: event.payload.noteId } }));
        window.dispatchEvent(new Event('session:documents-changed'));
        void refetchSessionsRef.current();
      }),
      listen<{ noteId: string; title: string; content: string }>('capture-rewritten', (event) => {
        window.dispatchEvent(new CustomEvent('note-updated', { detail: event.payload }));
      }),
      listen<{ noteId: string }>('capture-undone', (event) => {
        window.dispatchEvent(new CustomEvent('note-deleted', { detail: { noteId: event.payload.noteId } }));
      }),
    ];

    return () => {
      listeners.forEach((listener) => listener.then((stop) => stop()).catch(() => {}));
      window.removeEventListener('command-palette:toggle', handleCommandPaletteToggle);
      window.removeEventListener('workspace:open-settings', handleOpenSettings);
    };
  }, []);


  // Global Tauri drag & drop listener (handles file import; the sidebar opens the Library while dragging)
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

    const handleFileDrop = async (paths: string[], target: DropTarget) => {
      const pdfFiles = filterPdfPaths(paths);

      if (pdfFiles.length === 0) {
        toast.error('Please drop PDF files only');
        setIsDraggingFiles(false);
        return;
      }

      const activeSession = currentSessionRef.current;
      const targetSessionId = target === 'session' && activeSession ? activeSession.id : null;
      const effectiveTarget: DropTarget = targetSessionId ? 'session' : 'library';

      // the overlay must not sit under a question about a trashed PDF
      setIsDraggingFiles(false);

      try {
        const outcomes: DropImportOutcome[] = [];
        const failedNames: string[] = [];
        for (const path of pdfFiles) {
          try {
            const outcome = await documentService.importPDF(path, targetSessionId);
            if (!outcome) continue;
            outcomes.push({
              documentId: outcome.document.id,
              filePath: outcome.document.file_path,
              created: outcome.created,
              addedToSession: outcome.added_to_session,
              restored: outcome.restored,
            });
          } catch (err) {
            console.error(`Failed to import ${path}:`, err);
            failedNames.push(path.split(/[\\/]/).pop() || path);
          }
        }

        if (outcomes.length > 0) {
          const summary = summarizeDropOutcomes(outcomes, effectiveTarget, activeSession?.title);
          const undoAction = summary.undoPlan
            ? {
                label: 'Undo',
                onClick: async () => {
                  try {
                    if (targetSessionId) {
                      for (const docId of summary.undoPlan!.removeFromSessionIds) {
                        await documentService.removeFromSession(targetSessionId, docId);
                      }
                    }
                    for (const doc of summary.undoPlan!.deleteDocuments) {
                      // undoing an import leaves nothing to keep
                      await trashService.moveDocument(doc.id);
                      await trashService.deleteForever(doc.id);
                    }
                    window.dispatchEvent(new Event('vault:reload-documents'));
                    window.dispatchEvent(new Event('session:documents-changed'));
                    toast.info('Import undone');
                  } catch (undoError) {
                    console.error('Failed to undo PDF import:', undoError);
                    toast.error('Failed to undo import');
                  }
                },
              }
            : undefined;

          const duration = undoAction ? 6000 : 4000;
          if (summary.type === 'success') {
            toast.success(summary.message, duration, undoAction);
          } else {
            toast.info(summary.message, duration, undoAction);
          }

          window.dispatchEvent(new Event('vault:reload-documents'));
          window.dispatchEvent(new Event('session:documents-changed'));
        }

        if (failedNames.length > 0) {
          toast.error(`Failed to import ${failedNames.length} file${failedNames.length > 1 ? 's' : ''}: ${failedNames.join(', ')}`);
        }
      } catch (error) {
        console.error('Failed to import PDFs:', error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        toast.error(`Failed to import: ${errorMessage}`);
      } finally {
        setIsDraggingFiles(false);
      }
    };

    const computeTarget = (position?: { x: number; y: number }): DropTarget => {
      const rect = libraryZoneRef.current?.getBoundingClientRect() ?? null;
      return resolveDropTarget(
        position,
        rect,
        Boolean(currentSessionRef.current),
        window.devicePixelRatio || 1
      );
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

          if (payload.type === 'enter') {
            if (hasFiles) {
              draggingExternalRef.current = true;
              setIsDraggingFiles(true);
              const nextTarget = computeTarget(payload.position);
              dropTargetRef.current = nextTarget;
              setDropTarget(nextTarget);
            }
          } else if (payload.type === 'over') {
            if (draggingExternalRef.current || hasFiles) {
              draggingExternalRef.current = true;
              setIsDraggingFiles(true);
              const nextTarget = computeTarget(payload.position);
              dropTargetRef.current = nextTarget;
              setDropTarget(nextTarget);
            }
          } else if (payload.type === 'drop') {
            draggingExternalRef.current = false;
            if (hasFiles && payload.paths) {
              const finalTarget = payload.position
                ? computeTarget(payload.position)
                : dropTargetRef.current;
              void handleFileDrop(payload.paths, finalTarget);
            }
            setIsDraggingFiles(false);
          } else if (payload.type === 'leave' || payload.type === 'cancel') {
            draggingExternalRef.current = false;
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
  const handleSidebarLeave = () => {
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
        {/* Sidebar (session list + Library) - Always visible */}
        <Sidebar
          mode={sidebarMode}
          isVisible={sidebarVisible}
          onMouseEnter={handleSidebarEnter}
          onMouseLeave={handleSidebarLeave}
          onIndicatorClick={handleIndicatorClick}
          onOpenDocument={openDocumentTab}
          onNoteSelect={openNoteTab}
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
          <WorkspacePage
            splitViewOpen={splitViewOpen}
            onSplitViewChange={setSplitViewOpen}
          />
        </div>
      </div>
      <PeekHost />
      <LinkPeek />
      <TrashedImportDialog />
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        initialPrefix={searchPrefix}
        currentSessionId={currentSession?.id}
        actions={{
          onCreateSession: () => setShowSessionForm(true),
          onCreateNote: createNewNote,
          onOpenSettings: () => setSettingsOpen(true),
          onOpenDocument: openDocumentTab,
          onOpenNote: openNoteTab,
          onNavigateToSessions: () => window.dispatchEvent(new Event('workspace:open-sessions')),
        }}
      />

      <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <DropTargetOverlay
        visible={isDraggingFiles}
        sessionTitle={currentSession?.title}
        activeTarget={dropTarget}
        libraryZoneRef={libraryZoneRef}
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
