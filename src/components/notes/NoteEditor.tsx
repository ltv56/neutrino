import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StatusIcon } from '@/components/ui/StatusIcon';
import { listen } from '@tauri-apps/api/event';
import { noteService, documentService, noteLinkService, type Note } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { MarkdownEditor } from '@/components/ui/MarkdownEditor';
import { MarkdownToolbar } from '@/components/ui/MarkdownToolbar';
import { useEditorInsert } from '@/hooks/useEditorInsert';
import { useToolbarPreference } from '@/hooks';
import { useLinkCount } from '@/hooks/useLinkCount';
import NoteHeader from './NoteHeader';
import NoteAutocomplete from './NoteAutocomplete';
import SmartCaptureCard from '@/components/smartcapture/SmartCaptureCard';
import BacklinksSlidePanel from '@/components/links/BacklinksSlidePanel';
import type { ClipboardContent } from '@/types';
import './markdown.css';
import { log } from '../../lib/logger';
import { planRenameRewrites, type RenameRewrite } from '@/lib/wikilinkRename';

// Global tracker for auto-focused notes (shared across all NoteEditor instances)
const autoFocusedNotes = new Set<string>();

// Below this width the Links panel covers the note instead of sitting beside it.
const DOCK_MIN_WIDTH = 640;

interface NoteEditorProps {
  noteId?: string;
  sessionId?: string;
  documentId?: string;
  onClose: () => void;
  onSave?: (noteId: string) => void;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  noteId,
  sessionId,
  documentId,
  onClose,
  onSave,
}) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentNoteId, setCurrentNoteId] = useState<string | undefined>(noteId);
  const [lastSavedTitle, setLastSavedTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [errorTitleRef, setErrorTitleRef] = useState<string | null>(null);
  const [invalidCharWarning, setInvalidCharWarning] = useState<string | null>(null);
  const [readingMode, setReadingMode] = useState(false);
  const [isBacklinksPanelOpen, setIsBacklinksPanelOpen] = useState(false);
  const [canDockLinks, setCanDockLinks] = useState(true);

  // Smart capture state
  const [latestClipboard, setLatestClipboard] = useState<ClipboardContent | null>(null);
  const [showSmartCapture, setShowSmartCapture] = useState(false);
  const [captureCardDismissing, setCaptureCardDismissing] = useState(false);

  // Refs
  const rootRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const noteCreatedAtRef = useRef<string | null>(null);
  const prevLinksRef = useRef<string>('[]'); // Track previous links as JSON string
  // Links in a freshly loaded note may not be in the DB yet, so the first save always announces them.
  const linksAnnouncedRef = useRef(false);
  const instanceIdRef = useRef(Math.random().toString(36).substr(2, 9)); // Unique instance ID

  // Editor insert hook for toolbar
  const { editorViewRef, handleInsert } = useEditorInsert();

  // Toolbar preference (global, persisted in localStorage)
  const { showToolbar, toggleToolbar } = useToolbarPreference();
  const linkCount = useLinkCount(currentNoteId);

  const loadNote = useCallback(async () => {
    if (!noteId) return;

    setIsLoading(true);
    try {
      const note = await noteService.getById(noteId);
      if (note) {
        setTitle(note.title);
        setContent(note.content);
        setCurrentNoteId(note.id);
        linksAnnouncedRef.current = false;
        setLastSavedTitle(note.title);
        committedTitleRef.current = note.title;
        noteSessionIdRef.current = note.session_id ?? null;
        pendingRenameTitleRef.current = null;
        noteCreatedAtRef.current = note.created_at;
        // Restored tabs may carry a title saved before a rename
        window.dispatchEvent(new CustomEvent('note-title-changed', {
          detail: { noteId: note.id, title: note.title }
        }));

        // Initialize prevLinks for tracking changes
        const initialLinks = noteLinkService.parseLinks(note.content);
        prevLinksRef.current = JSON.stringify(initialLinks.map(l => l.text).sort());

        // Clear warnings when loading note from DB
        // DB value is always valid (no special chars)
        setInvalidCharWarning(null);
        setTitleError(null);
        setErrorTitleRef(null);

        // Dispatch note-activated event for links panel
        const eventDetail = { noteId: note.id, title: note.title };
        log.debug('[NoteEditor] Dispatching note-activated event:', eventDetail);

        // Set global state immediately (for LinksPanel to check on mount)
        window.__lastNoteActivated = eventDetail;
        window.__lastDocumentActivated = null;

        window.dispatchEvent(new CustomEvent('note-activated', {
          detail: eventDetail
        }));
      }
    } catch (err) {
      console.error('Failed to load note:', err);
    } finally {
      setIsLoading(false);
    }
  }, [noteId]);

  // Load note on mount
  useEffect(() => {
    if (noteId) {
      loadNote();
    }
  }, [noteId, loadNote]);

  // Auto-focus and select title after loading (only for newly created notes)
  useEffect(() => {
    // Skip if already auto-focused this specific note (check global Set)
    if (currentNoteId && autoFocusedNotes.has(currentNoteId)) {
      return;
    }

    if (!isLoading && title && title.startsWith('Untitled')) {
      // Auto-focus for:
      // 1. New unsaved notes (no noteId, no timestamp)
      // 2. Newly created notes (noteId exists, created < 5 seconds ago)
      // Skip for existing "Untitled" notes opened in split view (created > 5 seconds ago)

      const isNewNote = !currentNoteId || !noteCreatedAtRef.current ||
        (Date.now() - new Date(noteCreatedAtRef.current).getTime()) < 5000;

      if (isNewNote) {
        // Mark this note as auto-focused in global Set
        if (currentNoteId) {
          autoFocusedNotes.add(currentNoteId);
        }

        setTimeout(() => {
          if (titleInputRef.current) {
            titleInputRef.current.focus();
            titleInputRef.current.select();
          }
        }, 100);
      }
    }
  }, [isLoading, title, currentNoteId]);

  // Listen for updates from other NoteEditor instances (split view sync)
  useEffect(() => {
    const handleNoteUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{ noteId: string; title: string; content: string; instanceId?: string }>;
      const { noteId: updatedNoteId, title: newTitle, content: newContent, instanceId } = customEvent.detail;

      // Ignore if this event came from this same instance
      if (instanceId === instanceIdRef.current) {
        return;
      }

      // Only update if this is the same note but different instance
      if (currentNoteId && updatedNoteId === currentNoteId) {
        // Update state without triggering auto-save (already saved by other instance)
        setTitle(newTitle);
        setContent(newContent);
        setLastSavedTitle(newTitle);
      }
    };

    window.addEventListener('note-updated', handleNoteUpdate);
    return () => window.removeEventListener('note-updated', handleNoteUpdate);
  }, [currentNoteId]);

  const pendingSaveRef = useRef<{ noteId: string; title: string; content: string } | null>(null);

  // Title that links in other notes point to; it moves only when a rename is committed (blur/Enter).
  const committedTitleRef = useRef('');
  const noteSessionIdRef = useRef<string | null>(null);
  // Title a blur/Enter committed before its save landed; an older in-flight save must not consume it.
  const pendingRenameTitleRef = useRef<string | null>(null);

  const applyLinkRewrites = useCallback(async (items: RenameRewrite[], sourceNoteId: string) => {
    for (const item of items) {
      await noteService.update(item.id, item.title, item.newContent);
      await noteLinkService.syncLinks(item.id, noteLinkService.parseLinks(item.newContent));
      window.dispatchEvent(new CustomEvent('note-updated', {
        detail: { noteId: item.id, title: item.title, content: item.newContent }
      }));
    }
    window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId: sourceNoteId } }));
  }, []);

  const rewriteLinksForRename = useCallback(async (noteId: string, newTitle: string) => {
    const oldTitle = committedTitleRef.current;
    committedTitleRef.current = newTitle;
    if (!oldTitle.trim() || oldTitle === newTitle) return;
    const noteSession = noteSessionIdRef.current;
    try {
      // The renamed note itself is skipped: its text is being edited here.
      const others = (await noteService.getAll(noteSession)).filter((n) => n.id !== noteId);
      const plan = planRenameRewrites(others, noteSession, oldTitle, newTitle);
      if (plan.length === 0) return;
      await applyLinkRewrites(plan, noteId);
      const count = plan.length;
      toast.success(`Updated links in ${count} ${count === 1 ? 'note' : 'notes'}`, 6000, {
        label: 'Undo',
        onClick: async () => {
          try {
            // Reverse on the latest text so edits made since the rename are kept.
            const touched = new Set(plan.map((p) => p.id));
            const latest = (await noteService.getAll(noteSession)).filter((n) => touched.has(n.id));
            await applyLinkRewrites(planRenameRewrites(latest, noteSession, newTitle, oldTitle), noteId);
          } catch (undoErr) {
            console.error('[NoteEditor] Failed to undo link rename:', undoErr);
            toast.error('Failed to undo link updates');
          }
        },
      });
    } catch (renameErr) {
      console.error('[NoteEditor] Failed to update wikilinks after rename:', renameErr);
    }
  }, [applyLinkRewrites, toast]);

  // Auto-save with debounce
  const autoSave = useCallback(async (newTitle: string, newContent: string, titleChanged: boolean) => {
    // Check for invalid characters in title directly (don't rely on state)
    const invalidCharsPattern = /[/\\:*?"<>|]/;
    const hasInvalidChars = invalidCharsPattern.test(newTitle);

    // Don't save a title change if there's an invalid character; still allow saving body under lastSavedTitle.
    if ((titleError || hasInvalidChars) && titleChanged) {
      return;
    }

    const titleToSave =
      currentNoteId && (titleError || hasInvalidChars) && lastSavedTitle
        ? lastSavedTitle
        : newTitle;

    // Clear previous timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    if (currentNoteId) {
      pendingSaveRef.current = { noteId: currentNoteId, title: titleToSave, content: newContent };
    }

    // Debounce 300ms for both title and content
    const debounceTime = 300;
    saveTimeoutRef.current = setTimeout(async () => {
      pendingSaveRef.current = null;
      try {
        if (currentNoteId) {
          // Update existing note
          await noteService.update(currentNoteId, titleToSave, newContent);
          log.debug('[NoteEditor] ✅ Note saved:', { noteId: currentNoteId, title: titleToSave });

          // Sync links after save
          try {
            const parsedLinks = noteLinkService.parseLinks(newContent);
            const currentLinksJson = JSON.stringify(parsedLinks.map(l => l.text).sort());
            const hasLinksChanged = currentLinksJson !== prevLinksRef.current;

            await noteLinkService.syncLinks(currentNoteId, parsedLinks);

            // Dispatch links-updated event if links changed
            if (hasLinksChanged || !linksAnnouncedRef.current) {
              linksAnnouncedRef.current = true;
              prevLinksRef.current = currentLinksJson;
              window.dispatchEvent(new CustomEvent('links-updated', {
                detail: { noteId: currentNoteId }
              }));
            }
          } catch (err) {
            console.error('[NoteEditor] Failed to sync links:', err);
          }

          // Dispatch note-saved event for snapshot tracking
          window.dispatchEvent(new CustomEvent('note-saved', {
            detail: { noteId: currentNoteId, title: newTitle }
          }));

          // Dispatch note-updated event for syncing other instances
          window.dispatchEvent(new CustomEvent('note-updated', {
            detail: { noteId: currentNoteId, title: newTitle, content: newContent, instanceId: instanceIdRef.current }
          }));

          // Clear error on successful save
          if (titleError) {
            setTitleError(null);
            setErrorTitleRef(null);
          }

          // Compare titles, not the flag: a body edit inside the debounce replaces the title-change call
          if (titleToSave === newTitle && newTitle !== lastSavedTitle) {
            setLastSavedTitle(newTitle);

            // Update tab title and sidebar
            window.dispatchEvent(new CustomEvent('note-title-changed', {
              detail: { noteId: currentNoteId, title: newTitle }
            }));
          }

          // A title commit (blur/Enter) waits for its save before links move to the new title.
          if (pendingRenameTitleRef.current === newTitle && titleToSave === newTitle) {
            pendingRenameTitleRef.current = null;
            void rewriteLinksForRename(currentNoteId, newTitle);
          }
        } else {
          // Create new note
          // Don't save if both title and content are empty/whitespace
          if (!newTitle.trim() && !newContent.trim()) return;

          // Don't save if title is empty (even if content exists)
          // User must provide a title to create a note
          if (!newTitle.trim()) return;

          const newNote = await noteService.create(
            sessionId || null,
            documentId || null,
            null, // folder_id - will be added in future
            newTitle || 'Untitled',
            newContent,
            'concept'
          );
          setCurrentNoteId(newNote.id);
          setLastSavedTitle(newTitle);
          committedTitleRef.current = newTitle;
          noteSessionIdRef.current = newNote.session_id ?? null;
          onSave?.(newNote.id);

          // Clear error on successful save
          if (titleError) {
            setTitleError(null);
            setErrorTitleRef(null);
          }

          // Notify sidebar to select the new note and refresh any open Links panels
          window.dispatchEvent(new CustomEvent('note-created', {
            detail: { noteId: newNote.id }
          }));
          window.dispatchEvent(new CustomEvent('links-updated', {
            detail: { noteId: newNote.id }
          }));
          // Update tab title for newly created note
          window.dispatchEvent(new CustomEvent('note-title-changed', {
            detail: { noteId: newNote.id, title: newTitle }
          }));
        }
      } catch (err) {
        console.error('[AutoSave] Failed:', err);

        // Detailed error logging
        const errorMessage = err instanceof Error ? err.message : String(err);
        const errorStack = err instanceof Error ? err.stack : undefined;

        console.error('[AutoSave] Error details:', {
          error: errorMessage,
          stack: errorStack,
          noteId: currentNoteId,
          titleLength: newTitle.length,
          contentLength: newContent.length,
          titlePreview: newTitle.substring(0, 50),
          contentPreview: newContent.substring(0, 100),
          errorType: err?.constructor?.name,
          fullError: err,
        });

        // Check error types
        if (errorMessage.includes('UNIQUE constraint') || errorMessage.includes('duplicate')) {
          setTitleError(`A note with the title "${newTitle}" already exists in this session`);
          setErrorTitleRef(newTitle);
        } else if (errorMessage.includes('malformed') || errorMessage.includes('corrupt')) {
          console.error('[AutoSave] DATABASE CORRUPTION DETECTED!');
          console.error('[AutoSave] Content that caused error:', {
            title: newTitle,
            content: newContent,
            titleHex: Array.from(newTitle).map(c => c.charCodeAt(0).toString(16)).join(' '),
            contentHex: Array.from(newContent.substring(0, 100)).map(c => c.charCodeAt(0).toString(16)).join(' '),
          });
          toast.error('Database error - please check console for details');
        } else {
          toast.error(`Failed to save note: ${errorMessage}`);
        }
      }
    }, debounceTime);
  }, [currentNoteId, sessionId, documentId, onSave, lastSavedTitle, toast, titleError, rewriteLinksForRename]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let newTitle = e.target.value;

    // Trim leading spaces only (like file explorer)
    newTitle = newTitle.replace(/^\s+/, '');

    setTitle(newTitle);

    // Check for invalid filename characters: / \ : * ? " < > |
    const invalidChars = /[/\\:*?"<>|]/;
    if (invalidChars.test(newTitle)) {
      // Show persistent warning (like duplicate title error)
      setInvalidCharWarning('Invalid characters: / \\ : * ? " < > |');
    } else {
      // Clear warning when no invalid characters
      setInvalidCharWarning(null);
    }

    // Auto-clear duplicate error if user changes to a different title
    if (errorTitleRef && newTitle !== errorTitleRef) {
      setTitleError(null);
      setErrorTitleRef(null);
    }

    // Auto-save immediately while typing (will skip if invalid characters present)
    autoSave(newTitle, content, true);
  };

  // Commit the rename (blur or Enter): move links now, or once the pending title save lands.
  const commitTitle = () => {
    const hasInvalidChars = /[/\\:*?"<>|]/.test(title);
    if (!currentNoteId || !title.trim() || titleError || hasInvalidChars || title === committedTitleRef.current) return;
    if (title === lastSavedTitle) {
      pendingRenameTitleRef.current = null;
      void rewriteLinksForRename(currentNoteId, title);
    } else {
      pendingRenameTitleRef.current = title;
    }
  };

  const handleTitleBlur = () => {
    // Check for invalid characters in title directly (don't rely on state)
    const invalidCharsPattern = /[/\\:*?"<>|]/;
    const hasInvalidChars = invalidCharsPattern.test(title);

    commitTitle();

    // Update sidebar and tabbar when blur
    // Don't update if there's an error or invalid characters
    if (currentNoteId && title !== lastSavedTitle && !titleError && !hasInvalidChars) {
      // Update tab title and sidebar with optimistic update
      window.dispatchEvent(new CustomEvent('note-title-changed', {
        detail: { noteId: currentNoteId, title: title }
      }));
    }
  };

  const handleContentChange = (newContent: string) => {
    setContent(newContent);
    autoSave(title, newContent, false); // Content changed, title same
  };

  // Smart capture: dismiss card
  const dismissSmartCapture = useCallback(() => {
    setCaptureCardDismissing(true);
    setTimeout(() => {
      setShowSmartCapture(false);
      setCaptureCardDismissing(false);
      setLatestClipboard(null);
    }, 400);
  }, []);

  // Smart capture: insert content
  const handleInsertClipboard = useCallback(() => {
    if (!latestClipboard) return;

    let formattedContent = latestClipboard.content;
    if (latestClipboard.content_type === 'Code') {
      formattedContent = `\`\`\`\n${formattedContent}\n\`\`\``;
    } else if (latestClipboard.content_type === 'Url') {
      formattedContent = `[${formattedContent}](${formattedContent})`;
    }

    const nextContent = content.trim() ? content + '\n' + formattedContent : formattedContent;
    setContent(nextContent);
    setReadingMode(false); // Switch to edit mode
    void autoSave(title, nextContent, false);
    dismissSmartCapture();
  }, [latestClipboard, content, title, autoSave, dismissSmartCapture]);



  // Flush any pending debounced save on unmount, window close, or tray quit so edits are never dropped.
  useEffect(() => {
    const flushPending = () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = undefined;
      }
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        void noteService.update(pending.noteId, pending.title, pending.content).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', flushPending);

    let cancelled = false;
    let unlistenQuit: (() => void) | undefined;
    void listen('app-before-quit', flushPending)
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlistenQuit = fn;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', flushPending);
      if (unlistenQuit) unlistenQuit();
      flushPending();
    };
  }, []);

  // Cancel dismiss timer (for expand)
  const cancelDismissTimer = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = undefined;
    }
  }, []);

  // Restart dismiss timer (for collapse / mouse leave)
  const restartDismissTimer = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = setTimeout(() => dismissSmartCapture(), 6000);
  }, [dismissSmartCapture]);

  // Listen for clipboard changes
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupListener = async () => {
      unlisten = await listen<ClipboardContent>('clipboard-changed', (event) => {
        if (event.payload.context?.app_name.toLowerCase().includes('neutrino')) return;

        if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);

        setLatestClipboard(event.payload);
        setShowSmartCapture(true);
        setCaptureCardDismissing(false);

        dismissTimerRef.current = setTimeout(() => dismissSmartCapture(), 6000);
      });
    };

    setupListener();
    return () => {
      if (unlisten) unlisten();
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, [dismissSmartCapture]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setCanDockLinks(entry.contentRect.width >= DOCK_MIN_WIDTH));
    observer.observe(root);
    return () => observer.disconnect();
  }, [isLoading]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-xs text-secondary">Loading...</div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="flex h-full" style={{ position: 'relative' }}>
      <div className="flex flex-col flex-1 min-w-0">
      <NoteHeader
        linkCount={linkCount}
        isLinksOpen={isBacklinksPanelOpen}
        onToggleLinks={() => setIsBacklinksPanelOpen(!isBacklinksPanelOpen)}
        readingMode={readingMode}
        onToggleReadingMode={() => setReadingMode(!readingMode)}
        showToolbar={showToolbar}
        onToggleToolbar={toggleToolbar}
      />

      {/* Content */}
      <div className="flex-1 overflow-hidden flex justify-center px-4">
        <div className="h-full flex flex-col w-full" style={{ maxWidth: '800px' }}>
          {showToolbar && !readingMode && (
            <div
              className="mx-8 mt-2 overflow-hidden rounded-md"
              style={{ backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border)' }}
            >
              <MarkdownToolbar onInsert={handleInsert} editorViewRef={editorViewRef} />
            </div>
          )}

          {/* Title input */}
          <div className="pr-8 pt-6 pb-2 relative" style={{ paddingLeft: 'calc(2rem + 6px)' }}>
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              onChange={handleTitleChange}
              onBlur={handleTitleBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  commitTitle();
                  if (editorViewRef.current) editorViewRef.current.focus();
                  else e.currentTarget.blur();
                }
              }}
              placeholder="Untitled"
              className="font-bold outline-none border-none w-full"
              style={{
                backgroundColor: 'transparent',
                color: 'var(--fg-primary)',
                fontSize: '2rem',
                lineHeight: '1.2',
                margin: 0,
                padding: 0,
              }}
            />

            {(titleError || invalidCharWarning) && (
              <div
                role="alert"
                className="absolute rounded-md z-50 flex items-center gap-2 shadow-lg"
                style={{
                  right: '160px',
                  top: 'calc(50% + 2px)',
                  backgroundColor: 'var(--bg-tertiary)',
                  border: '1px solid var(--border)',
                  padding: '5px 10px 5px 6px',
                  maxWidth: '500px',
                }}
              >
                <StatusIcon kind={titleError ? 'error' : 'warning'} size="sm" />
                <p className="text-xs" style={{ color: 'var(--fg-primary)', fontWeight: 500, lineHeight: '1.4', margin: 0 }}>
                  {titleError || invalidCharWarning}
                </p>
              </div>
            )}
          </div>

          {/* Editor */}
          <div className="flex-1 px-8 pb-8 overflow-hidden">
            <div
              className="note-body h-full overflow-hidden"
              onFocus={() => {
                if (showSmartCapture) dismissSmartCapture();
              }}
            >
              <MarkdownEditor
                content={content}
                onChange={handleContentChange}
                placeholder="Start writing..."
                autoFocus={false}
                readOnly={readingMode}
                onEditorReady={(view) => { editorViewRef.current = view; }}
                sessionId={sessionId}
                noteId={currentNoteId}
              />
            </div>
          </div>
        </div>
      </div>

      </div>

      {/* Smart Capture Card */}
      {showSmartCapture && latestClipboard && (
        <SmartCaptureCard
          clipboardData={latestClipboard}
          onInsert={handleInsertClipboard}
          onDismiss={dismissSmartCapture}
          isDismissing={captureCardDismissing}
          onExpand={cancelDismissTimer}
          onCollapse={restartDismissTimer}
        />
      )}

      {/* Backlinks Slide Panel */}
      <BacklinksSlidePanel
        isOpen={isBacklinksPanelOpen}
        noteId={currentNoteId}
        docked={canDockLinks}
        onClose={() => setIsBacklinksPanelOpen(false)}
        onNoteSelect={(noteId, title) => {
          window.dispatchEvent(new CustomEvent('open-note-split-view', {
            detail: { noteId, title }
          }));
        }}
        onDocumentSelect={(documentId, title) => {
          window.dispatchEvent(new CustomEvent('open-document-split-view', {
            detail: { documentId, title }
          }));
        }}
      />
    </div>
  );
};

export default NoteEditor;
