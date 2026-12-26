import React, { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { PaneContext } from '@/contexts/PaneContext';
import { focusTarget, registerTarget, removeBlock, blockRange, type NoteTarget } from '@/lib/noteTargets';
import { saveNoteText } from '@/services/noteText';
import { remoteContent } from '@/lib/remoteContent';
import { noteService, noteLinkService } from '@/services';
import { NOTE_MOVED, type NoteMoved } from '@/services/noteMove';
import { listen } from '@tauri-apps/api/event';
import { useNoteRenameLinks } from '@/hooks/useNoteRenameLinks';
import { useClipboardCapture } from '@/hooks/useClipboardCapture';
import { formatClipboardForNote, appendToNote } from '@/lib/clipboardInsert';
import { useToast } from '@/contexts/ToastContext';
import { MarkdownEditor } from '@/components/ui/MarkdownEditor';
import { MarkdownToolbar } from '@/components/ui/MarkdownToolbar';
import { afterTable } from '@/components/ui/markdown-editor/plugins/tables';
import { useEditorInsert } from '@/hooks/useEditorInsert';
import { useToolbarPreference } from '@/hooks';
import { useLinkCount } from '@/hooks/useLinkCount';
import { useNoteFind } from '@/hooks/useNoteFind';
import NoteHeader from './NoteHeader';
import NoteFindBar from './NoteFindBar';
import { saveStatus, titleForSave } from '@/lib/noteSaveStatus';
import { toExportMarkdown } from '@/lib/exportMarkdown';
import SmartCaptureCard from '@/components/smartcapture/SmartCaptureCard';
import BacklinksSlidePanel from '@/components/links/BacklinksSlidePanel';
import './markdown.css';
import { log } from '../../lib/logger';

// Global tracker for auto-focused notes (shared across all NoteEditor instances)
const autoFocusedNotes = new Set<string>();

// Below this width the Links panel covers the note instead of sitting beside it.
const DOCK_MIN_WIDTH = 640;

interface NoteEditorProps {
  noteId?: string;
  sessionId?: string;
  documentId?: string;
  onSave?: (noteId: string) => void;
  isFocused?: boolean; // Only the focused split pane answers Ctrl+F
  autoFocus?: boolean;
  // In the side panel of a PDF: narrow margins, and `actions` in place of its own Links
  panel?: { id: string; actions: React.ReactNode };
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  noteId,
  sessionId,
  documentId,
  onSave,
  isFocused = true,
  autoFocus = false,
  panel,
}) => {
  const isInPanel = panel !== undefined;
  const panelId = panel?.id;
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentNoteId, setCurrentNoteId] = useState<string | undefined>(noteId);
  // set once the text on screen is this note's own: the editor also mounts, empty, before that
  const [loadedNoteId, setLoadedNoteId] = useState<string>();
  const loadRef = useRef(0);
  const [lastSavedTitle, setLastSavedTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [errorTitleRef, setErrorTitleRef] = useState<string | null>(null);
  const [invalidCharWarning, setInvalidCharWarning] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  const [isBacklinksPanelOpen, setIsBacklinksPanelOpen] = useState(false);
  const [canDockLinks, setCanDockLinks] = useState(true);

  const {
    latestClipboard,
    showSmartCapture,
    captureCardDismissing,
    dismissSmartCapture,
    cancelDismissTimer,
    restartDismissTimer,
  } = useClipboardCapture();

  // Refs
  const rootRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const noteCreatedAtRef = useRef<string | null>(null);
  const prevLinksRef = useRef<string>('[]'); // Track previous links as JSON string
  // Links in a freshly loaded note may not be in the DB yet, so the first save always announces them.
  const linksAnnouncedRef = useRef(false);
  const pane = useContext(PaneContext);
  const instanceIdRef = useRef(Math.random().toString(36).substr(2, 9)); // Unique instance ID

  // Editor insert hook for toolbar
  const { editorViewRef, handleInsert } = useEditorInsert();

  // Toolbar preference (global, persisted in localStorage)
  const { showToolbar, toggleToolbar } = useToolbarPreference();
  const linkCount = useLinkCount(currentNoteId);
  const find = useNoteFind({ viewRef: editorViewRef, rootRef, noteId, isFocused, isReadOnly: readingMode });

  const { committedTitleRef, noteSessionIdRef, pendingRenameTitleRef, rewriteLinksForRename } = useNoteRenameLinks();

  const loadNote = useCallback(async () => {
    if (!noteId) return;

    const load = ++loadRef.current;
    setIsLoading(true);
    try {
      const note = await noteService.getById(noteId);
      if (load !== loadRef.current) return; // another note was asked for meanwhile
      if (note) {
        setLoadedNoteId(note.id);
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
        setSaveFailed(false);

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
      if (load === loadRef.current) setIsLoading(false);
    }
  }, [noteId, committedTitleRef, noteSessionIdRef, pendingRenameTitleRef]);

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
        // straight into the editor, so Ctrl+Z here cannot undo what the other editor typed
        const view = editorViewRef.current;
        const change = view && remoteContent(view.state, newContent);
        if (change) view.dispatch(change);
        setContent(newContent);
        setLastSavedTitle(newTitle);
        pendingSaveRef.current = null; // the other editor's text replaced ours
        saveSeqRef.current++;
        // the title shown is now the saved one, so earlier complaints about it no longer apply
        setInvalidCharWarning(null);
        setTitleError(null);
        setErrorTitleRef(null);
        setSaveFailed(false);
      }
    };

    window.addEventListener('note-updated', handleNoteUpdate);
    return () => window.removeEventListener('note-updated', handleNoteUpdate);
  }, [currentNoteId, editorViewRef]);

  // Moved to another session: a later rename must change the links there, and the title can be another one
  useEffect(() => {
    const handleNoteMoved = (event: Event) => {
      const { noteId: movedNoteId, sessionId: newSession, title: newTitle } = (event as CustomEvent<NoteMoved>).detail;
      if (!currentNoteId || movedNoteId !== currentNoteId) return;
      noteSessionIdRef.current = newSession;
      committedTitleRef.current = newTitle;
      // a save that is still waiting would write the old title back
      if (pendingSaveRef.current?.title === lastSavedTitle) {
        pendingSaveRef.current = { ...pendingSaveRef.current, title: newTitle };
      }
      // keeps a title that is being typed
      setTitle((shown) => (shown === lastSavedTitle ? newTitle : shown));
      setLastSavedTitle(newTitle);
    };
    window.addEventListener(NOTE_MOVED, handleNoteMoved);
    return () => window.removeEventListener(NOTE_MOVED, handleNoteMoved);
  }, [currentNoteId, lastSavedTitle, committedTitleRef, noteSessionIdRef]);

  const pendingSaveRef = useRef<{ noteId: string; title: string; content: string } | null>(null);
  // only the newest write may report its result
  const saveSeqRef = useRef(0);

  // Auto-save with debounce
  const autoSave = useCallback(async (newTitle: string, newContent: string, titleChanged: boolean) => {
    // Check for invalid characters in title directly (don't rely on state)
    const invalidCharsPattern = /[/\\:*?"<>|]/;
    const hasInvalidChars = invalidCharsPattern.test(newTitle);

    // Don't save a title change if there's an invalid character; still allow saving body under lastSavedTitle.
    if ((titleError || hasInvalidChars) && titleChanged) {
      return;
    }

    const plannedTitle = titleForSave(newTitle, currentNoteId ? lastSavedTitle : '', !!titleError || hasInvalidChars);

    // Clear previous timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    if (currentNoteId) {
      pendingSaveRef.current = { noteId: currentNoteId, title: plannedTitle, content: newContent };
    }

    // Debounce 300ms for both title and content
    const debounceTime = 300;
    saveTimeoutRef.current = setTimeout(async () => {
      // a move to another session can have changed it
      const titleToSave = pendingSaveRef.current?.title ?? plannedTitle;
      pendingSaveRef.current = null;
      const seq = ++saveSeqRef.current;
      try {
        if (currentNoteId) {
          // Update existing note
          await noteService.update(currentNoteId, titleToSave, newContent);
          log.debug('[NoteEditor] ✅ Note saved:', { noteId: currentNoteId, title: titleToSave });
          if (seq === saveSeqRef.current) setSaveFailed(false);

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
            detail: { noteId: currentNoteId, title: titleToSave }
          }));

          // Dispatch note-updated event for syncing other instances
          window.dispatchEvent(new CustomEvent('note-updated', {
            detail: { noteId: currentNoteId, title: titleToSave, content: newContent, instanceId: instanceIdRef.current }
          }));

          // Clear the error only once the typed title itself got written
          if (titleError && titleToSave === newTitle) {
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
        if (seq !== saveSeqRef.current) return;
        setSaveFailed(true);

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
        const duplicate = errorMessage.includes('UNIQUE constraint') || errorMessage.includes('duplicate');

        // Unless a newer edit is waiting, leave this one for the flush on close
        if (currentNoteId && !pendingSaveRef.current) {
          const title = duplicate && lastSavedTitle ? lastSavedTitle : titleToSave;
          pendingSaveRef.current = { noteId: currentNoteId, title, content: newContent };
        }

        if (duplicate) {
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
  }, [currentNoteId, sessionId, documentId, onSave, lastSavedTitle, toast, titleError, rewriteLinksForRename, committedTitleRef, noteSessionIdRef, pendingRenameTitleRef]);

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

  // Smart capture: insert content
  const handleInsertClipboard = useCallback(() => {
    if (!latestClipboard) return;

    const nextContent = appendToNote(content, formatClipboardForNote(latestClipboard.content, latestClipboard.content_type));
    setContent(nextContent);
    setReadingMode(false); // Switch to edit mode
    void autoSave(title, nextContent, false);
    dismissSmartCapture();
  }, [latestClipboard, content, title, autoSave, dismissSmartCapture]);

  // Receive 1-click Quote-to-Note blocks from an open PDF pane
  const quoteRef = useRef({ title, insert: (_: string): void => {}, remove: (_: string): boolean => false });
  useEffect(() => {
    quoteRef.current = {
      title,
      insert: (markdown) => {
        const view = editorViewRef.current;
      if (view && !readingMode) {
        const doc = view.state.doc;
        const rawPos = view.state.selection.main.to;
        // Untouched cursor at offset 0 of a non-empty note appends at the end instead of prepending above content
        const pos = afterTable(view.state, rawPos === 0 && doc.length > 0 ? doc.length : rawPos);
        const line = doc.lineAt(pos);
        const prefix =
          pos === 0
            ? ''
            : line.text.trim().length > 0
              ? '\n\n'
              : doc.sliceString(pos - 1, pos) !== '\n'
                ? '\n'
                : '';
        const insertText = `${prefix}${markdown}\n`;
        view.dispatch({
          changes: { from: pos, to: pos, insert: insertText },
          selection: { anchor: pos + insertText.length },
        });
      } else {
        const nextContent = appendToNote(content, markdown);
        setContent(nextContent);
        setReadingMode(false);
        void autoSave(title, nextContent, false);
      }
      },
      remove: (markdown) => {
        const view = editorViewRef.current;
        if (view && !readingMode) {
          // cut just the block: replacing the whole text would redraw every card
          const range = blockRange(view.state.doc.toString(), markdown);
          if (range) view.dispatch({ changes: range });
          return range !== null;
        }
        const next = removeBlock(content, markdown);
        if (next === null) return false;
        setContent(next);
        void autoSave(title, next, false);
        return true;
      },
    };
  }, [content, title, readingMode, autoSave, editorViewRef]);

  useEffect(() => {
    if (!currentNoteId || isLoading || (noteId && noteId !== currentNoteId)) return;
    const target: NoteTarget = {
      id: currentNoteId,
      panelId,
      title: () => quoteRef.current.title,
      insert: (block) => quoteRef.current.insert(block),
      remove: (block) => quoteRef.current.remove(block),
    };
    const off = registerTarget(target);
    const root = rootRef.current;
    const onFocus = (): void => focusTarget(target);
    root?.addEventListener('focusin', onFocus);
    return () => {
      root?.removeEventListener('focusin', onFocus);
      off();
    };
  }, [currentNoteId, noteId, isLoading, panelId]);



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
        // another editor can have the note open
        void saveNoteText(pending.noteId, pending.title, pending.content, instanceIdRef.current)
          .then(() => window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId: pending.noteId } })))
          .catch((err) => log.error('Failed to save the last edit of a note:', err));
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
        <div className="text-xs text-secondary loading-late">Loading...</div>
      </div>
    );
  }

  const status = currentNoteId ? saveStatus({
    failed: saveFailed,
    rejected: !!titleError || /[/\\:*?"<>|]/.test(title),
    typed: title,
    lastSaved: lastSavedTitle,
  }) : null;
  const titleHint = titleError || invalidCharWarning;

  const exportMarkdown = async (): Promise<void> => {
    try {
      const path = await noteService.exportMarkdown(title, toExportMarkdown(content));
      if (path) toast.success(`Exported to ${path}`);
    } catch (error) {
      log.error('Failed to export note:', error);
      toast.error(String(error));
    }
  };

  return (
    <div ref={rootRef} className="flex h-full" style={{ position: 'relative' }}>
      <div className="flex flex-col flex-1 min-w-0">
      <NoteHeader
        status={status}
        onRetrySave={() => void autoSave(title, content, false)}
        linkCount={linkCount}
        isLinksOpen={isBacklinksPanelOpen}
        onToggleLinks={() => setIsBacklinksPanelOpen(!isBacklinksPanelOpen)}
        readingMode={readingMode}
        onToggleReadingMode={() => setReadingMode(!readingMode)}
        showToolbar={showToolbar}
        onToggleToolbar={toggleToolbar}
        onExport={() => void exportMarkdown()}
        panelActions={panel?.actions}
      />

      {/* Content */}
      <div
        className={`relative flex-1 overflow-hidden flex justify-center ${isInPanel ? '' : 'px-4'}`}
        // the title moves down so the bar does not cover it
        style={{ paddingTop: find.isOpen ? (find.isReplacing ? 64 : 32) + (isInPanel ? 14 : 0) : undefined }}
      >
        {find.isOpen && (
          <NoteFindBar find={find} canReplace={!readingMode} side={isBacklinksPanelOpen && !canDockLinks ? 'left' : 'right'} />
        )}
        <div className="h-full flex flex-col w-full" style={{ maxWidth: '800px' }}>
          {showToolbar && !readingMode && (
            <div
              className={`${isInPanel ? 'mx-3' : 'mx-8'} mt-2 overflow-hidden rounded-md`}
              style={{ backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border)' }}
            >
              <MarkdownToolbar onInsert={handleInsert} editorViewRef={editorViewRef} />
            </div>
          )}

          {/* Title input */}
          <div
            className={`relative ${isInPanel ? 'pr-4 pt-1.5 pb-1' : 'pr-8 pt-6 pb-2'}`}
            style={{ paddingLeft: isInPanel ? 'calc(1rem + 6px)' : 'calc(2rem + 6px)' }}
          >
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
                fontSize: isInPanel ? '1.2rem' : '2rem',
                lineHeight: '1.2',
                margin: 0,
                padding: 0,
              }}
            />

            {titleHint && (
              <p role="alert" className="text-xs mt-1" style={{ color: 'var(--fg-tertiary)' }}>
                {titleHint}
                {status?.kind === 'title-kept' && ` · still saved as "${status.title.trim()}"`}
              </p>
            )}
          </div>

          {/* Editor */}
          <div className={`flex-1 overflow-hidden ${isInPanel ? 'px-4 pb-2' : 'px-8 pb-8'}`}>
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
                autoFocus={autoFocus}
                readOnly={readingMode}
                onEditorReady={(view) => { editorViewRef.current = view; }}
                sessionId={sessionId}
                noteId={currentNoteId}
                historyKey={loadedNoteId && loadedNoteId === currentNoteId ? `${pane}:${loadedNoteId}` : undefined}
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
