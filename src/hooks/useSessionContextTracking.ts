import { useRef, useEffect } from 'react';
import { noteService, contextService, readingBehaviorTracker, autoContextCapture, phasePersistenceService, documentPositionTracker } from '@/services';
import type { ResearchSession } from '@/types';
import { log } from '@/lib/logger';

interface SnapshotEventDetail {
  noteId?: string;
  highlightId?: string;
  pageNumber?: number;
  content?: string;
  documentId?: string;
  documentTitle?: string;
}

/** Keeps the saved context snapshot, auto-capture and phase persistence in step with the current session. */
export function useSessionContextTracking(currentSession: ResearchSession | null | undefined): void {
  const hasNewActivitySinceLoad = useRef(false);

  // Activity tracking for auto-capture (Tier 2)
  const activityCountRef = useRef({ highlights: 0, notes: 0 });

  // Listen for activity events and update only the relevant part of snapshot
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const updateSnapshotIncremental = async (eventType: string, detail?: SnapshotEventDetail) => {
      if (!currentSession || !detail) {
        return;
      }

      // Debounce to avoid too many writes
      clearTimeout(timer);

      const doSave = async () => {
        try {
          const existingSnapshot = await contextService.getSnapshot(currentSession.id);
          let shouldReset = false;

          if (!hasNewActivitySinceLoad.current && existingSnapshot) {
            // First activity after load → reset old snapshot
            if (existingSnapshot.last_document || existingSnapshot.last_highlight || existingSnapshot.last_note) {
              shouldReset = true;
            }
          }

          let snapshot;
          if (shouldReset || !existingSnapshot) {
            // Reset: create fresh snapshot (clears all old data including AI insights)
            snapshot = contextService.buildSnapshot({
              activeSessionId: currentSession.id,
              sessionGoal: currentSession.goal,
            });
            // NOTE: AI insights are intentionally NOT preserved
            // They will be regenerated on next app close/activity threshold
          } else {
            // Preserve existing snapshot, will update/add activity below
            snapshot = existingSnapshot;

            // Initialize recent arrays from last_* if empty (for backward compatibility)
            if (!snapshot.recent_notes?.length && snapshot.last_note) {
              snapshot.recent_notes = [snapshot.last_note];
            }
            if (!snapshot.recent_highlights?.length && snapshot.last_highlight) {
              snapshot.recent_highlights = [snapshot.last_highlight];
            }
          }

          // Mark that we now have new activity
          hasNewActivitySinceLoad.current = true;

          // Add the new activity data
          if (eventType === 'note-saved') {
            const { noteId } = detail;
            if (!noteId) return;
            const note = await noteService.getById(noteId);
            if (note) {
              const noteInfo = {
                id: note.id,
                title: note.title,
                // Store more content for AI analysis (2000 chars)
                content_preview: note.content.substring(0, 2000),
                created_at: note.created_at,
              };

              // recent_notes is source of truth (keep last 5, avoid duplicates)
              const recentNotes = snapshot.recent_notes || [];
              const existingIndex = recentNotes.findIndex(n => n.id === note.id);
              if (existingIndex >= 0) {
                // Update existing and move to front
                recentNotes.splice(existingIndex, 1);
              }
              recentNotes.unshift(noteInfo);
              snapshot.recent_notes = recentNotes.slice(0, 5);

              // last_note = first element of recent_notes
              snapshot.last_note = snapshot.recent_notes[0];
            }
          } else if (eventType === 'highlight-created') {
            const { highlightId, pageNumber, content } = detail;
            if (!highlightId || pageNumber === undefined) return;
            const highlightInfo = {
              id: highlightId,
              content: content || '',
              note: '',
              page_number: pageNumber,
              created_at: new Date().toISOString(),
            };

            // recent_highlights is source of truth (keep last 5)
            const recentHighlights = snapshot.recent_highlights || [];
            recentHighlights.unshift(highlightInfo);
            snapshot.recent_highlights = recentHighlights.slice(0, 5);

            // last_highlight = first element of recent_highlights
            snapshot.last_highlight = snapshot.recent_highlights[0];
          } else if (eventType === 'pdf:page-change') {
            const { documentId, documentTitle } = detail;
            if (!documentId || !documentTitle) return;
            // Read from centralized tracker (single source of truth, updated immediately by PDFViewer)
            const pageNumber = documentPositionTracker.getPage(documentId) || detail.pageNumber || 1;
            snapshot.last_document = {
              document_id: documentId,
              document_title: documentTitle,
              page_number: pageNumber,
              scroll_position: 0,
            };
          }

          await contextService.saveSnapshot(currentSession.id, snapshot);
        } catch (error) {
          console.error('[ContextSnapshot] Failed to update incrementally:', error);
        }
      };

      timer = setTimeout(doSave, 2000); // Wait 2s after last activity
    };

    const handleNoteSaved = (event: Event) => {
      if (!currentSession) return;
      readingBehaviorTracker.recordNote();
      updateSnapshotIncremental('note-saved', (event as CustomEvent).detail);

      // Track activity for auto-capture (Tier 2)
      activityCountRef.current.notes += 1;
      autoContextCapture.captureOnActivity(
        currentSession.id,
        currentSession.goal,
        activityCountRef.current.highlights,
        activityCountRef.current.notes
      ).then(captured => {
        if (captured) {
          // Reset counters after successful capture
          activityCountRef.current = { highlights: 0, notes: 0 };
        }
      });
    };

    const handleHighlightCreated = (event: Event) => {
      if (!currentSession) return;
      const detail = (event as CustomEvent).detail;
      const hasNote = detail?.note && detail.note.length > 0;
      readingBehaviorTracker.recordHighlight(hasNote);
      updateSnapshotIncremental('highlight-created', detail);

      // Track activity for auto-capture (Tier 2)
      activityCountRef.current.highlights += 1;
      autoContextCapture.captureOnActivity(
        currentSession.id,
        currentSession.goal,
        activityCountRef.current.highlights,
        activityCountRef.current.notes
      ).then(captured => {
        if (captured) {
          // Reset counters after successful capture
          activityCountRef.current = { highlights: 0, notes: 0 };
        }
      });
    };

    const handlePageChange = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.pageNumber) {
        readingBehaviorTracker.changePage(detail.pageNumber);
      }
      updateSnapshotIncremental('pdf:page-change', detail);
    };

    window.addEventListener('note-saved', handleNoteSaved);
    window.addEventListener('highlight-created', handleHighlightCreated);
    window.addEventListener('pdf:page-change', handlePageChange);

    return () => {
      window.removeEventListener('note-saved', handleNoteSaved);
      window.removeEventListener('highlight-created', handleHighlightCreated);
      window.removeEventListener('pdf:page-change', handlePageChange);
      clearTimeout(timer);
    };
  }, [currentSession]);

  // Auto-capture context on app close (Tier 1 - Primary)
  useEffect(() => {
    if (!currentSession) return;

    // Cleanup function runs when component unmounts (app closes)
    return () => {
      log.debug('[AutoCapture] App closing, triggering auto-capture...');
      // Use void to ignore promise - this is fire-and-forget on unmount
      void autoContextCapture.captureOnClose(currentSession.id, currentSession.goal);
    };
  }, [currentSession]);

  // Initialize Phase Persistence Service for offline-first phase saving
  useEffect(() => {
    if (currentSession) {
      phasePersistenceService.init(currentSession.id);
    }

    return () => {
      phasePersistenceService.cleanup();
    };
    // re-init only when the session changes, not on goal or title edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSession?.id]);

  // the first activity in a session starts a fresh snapshot
  useEffect(() => {
    hasNewActivitySinceLoad.current = false;
  }, [currentSession]);
}
