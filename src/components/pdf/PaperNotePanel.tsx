import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Columns2, Plus } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { NoteEditor } from '@/components/notes/NoteEditor';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext } from '@/hooks/sessions/useSessionsContext';
import type { PaperNote } from '@/hooks/usePaperNote';
import { findTarget } from '@/lib/noteTargets';
import { freeTitle, notesOfPaper } from '@/lib/paperNote';
import { OVERLAYS } from '@/lib/pdfShortcuts';
import { noteLinkService, noteService, sessionService } from '@/services';
import type { Note } from '@/services/notes';
import QuoteTargetDialog from './QuoteTargetDialog';

interface PaperNotePanelProps {
  /** Tells the note in this panel from its other editors. */
  panelId: string;
  documentId: string;
  documentTitle: string;
  sessionId: string | undefined;
  note: PaperNote;
  /** The last click or focus was in here, so the keys are for the note. */
  isActive: boolean;
  onActive: (isActive: boolean) => void;
  onOpenBeside: (noteId: string, title: string) => void;
}

const CHANGES = ['links-updated', 'note-created', 'note-deleted'];
const BUTTON = `rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`;

/** Null until loaded. */
function useNotesOfPaper(documentId: string, isWanted: boolean): Note[] | 'failed' | null {
  const [notes, setNotes] = useState<Note[] | 'failed' | null>(null);
  useEffect(() => {
    if (!isWanted) return;
    let latest = 0;
    const load = (): void => {
      const request = ++latest;
      Promise.all([noteService.getAll(), noteLinkService.getDocumentBacklinks(documentId)])
        .then(([all, { incoming }]) => notesOfPaper(all, incoming.map(({ link }) => link.source_note_id), documentId))
        .catch((err): 'failed' => {
          console.error('Failed to list the notes of a paper:', err);
          return 'failed';
        })
        .then((found) => request === latest && setNotes(found));
    };
    load();
    CHANGES.forEach((name) => window.addEventListener(name, load));
    return () => {
      latest = -1;
      CHANGES.forEach((name) => window.removeEventListener(name, load));
    };
  }, [documentId, isWanted]);
  return notes;
}

/** The note written beside a paper, or the ways to get one. */
const PaperNotePanel: React.FC<PaperNotePanelProps> = ({ panelId, documentId, documentTitle, sessionId, note, isActive, onActive, onOpenBeside }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const { refetch } = useSessionsContext();
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const isCreatingRef = useRef(false);
  const related = useNotesOfPaper(documentId, note.id === null);

  useEffect(() => {
    const follow = (e: Event): void => {
      const target = e.target as Element;
      // a menu or picker of the note is drawn outside it
      if (!target.closest?.(OVERLAYS)) onActive(boxRef.current?.contains(target) ?? false);
    };
    document.addEventListener('focusin', follow, true);
    document.addEventListener('pointerdown', follow, true);
    return () => {
      document.removeEventListener('focusin', follow, true);
      document.removeEventListener('pointerdown', follow, true);
      onActive(false);
    };
  }, [onActive]);

  const create = async (name: string): Promise<void> => {
    if (isCreatingRef.current) return;
    isCreatingRef.current = true;
    try {
      // a note without a session is listed nowhere
      const home = sessionId ?? (await sessionService.getOrCreateQuickNotesSession()).id;
      if (!sessionId) void refetch();
      const inSession = (await noteService.getAll()).filter((n) => n.session_id === home);
      const title = freeTitle(name, inSession.map((n) => n.title));
      const { id } = await noteService.create(home, documentId, null, title, '');
      setCreatedId(id);
      note.open(id);
      window.dispatchEvent(new CustomEvent('note-created', { detail: { noteId: id } }));
    } catch (err) {
      console.error('Failed to create a note for a paper:', err);
      toast.error('Could not create the note');
    } finally {
      isCreatingRef.current = false;
    }
  };

  const closePicker = useCallback(() => {
    picker?.focus();
    setPicker(null);
  }, [picker]);

  const { id } = note;
  const box = picker?.getBoundingClientRect();
  return (
    <div ref={boxRef} className="flex min-h-0 flex-1 select-text flex-col">
      {id && (
        <NoteEditor
          key={id}
          noteId={id}
          sessionId={sessionId}
          isFocused={isActive}
          autoFocus={id === createdId}
          panel={{
            id: panelId,
            actions: (
              <>
                <button type="button" onClick={(e) => setPicker(e.currentTarget)} aria-haspopup="dialog" className={BUTTON} style={{ color: 'var(--fg-secondary)' }}>
                  Change note
                </button>
                <Tooltip content="Open in split view" placement="bottom">
                  <button
                    type="button"
                    aria-label="Open in split view"
                    onClick={() => onOpenBeside(id, findTarget(id, panelId)?.title() || 'Untitled')}
                    className={BUTTON}
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    <Columns2 size={14} />
                  </button>
                </Tooltip>
              </>
            ),
          }}
        />
      )}
      {id === null && related && (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {related !== 'failed' && related.length > 0 ? (
            <>
              <p className="px-3.5 pb-1 pt-3 text-[11px] font-semibold" style={{ color: 'var(--fg-tertiary)' }}>
                Notes on this paper
              </p>
              {related.map(({ id: noteId, title }) => (
                <button
                  key={noteId}
                  type="button"
                  onClick={() => note.open(noteId)}
                  className={`mx-1.5 block w-[calc(100%-0.75rem)] truncate rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-active)] ${FOCUS_RING_CLASS}`}
                  style={{ color: 'var(--fg-primary)' }}
                >
                  {title.trim() || 'Untitled'}
                </button>
              ))}
            </>
          ) : (
            <div className="px-6 pb-4 pt-7 text-center text-xs" style={{ color: 'var(--fg-secondary)' }}>
              <p className="mb-1 text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
                {related === 'failed' ? 'Couldn\'t load the notes of this paper' : 'No note for this paper yet'}
              </p>
              Quotes you add go into the note open here.
            </div>
          )}
          <div className="mx-3.5 mt-1.5 flex items-center justify-between border-t pt-1.5" style={{ borderColor: 'var(--border)' }}>
            <button type="button" onClick={() => void create(documentTitle)} className={`${BUTTON} -ml-2 flex items-center gap-1`} style={{ color: 'var(--link-text)' }}>
              <Plus size={13} /> New note
            </button>
            <button type="button" onClick={(e) => setPicker(e.currentTarget)} aria-haspopup="dialog" className={`${BUTTON} -mr-2`} style={{ color: 'var(--fg-secondary)' }}>
              Choose a note…
            </button>
          </div>
        </div>
      )}
      {box && (
        <QuoteTargetDialog
          anchor={{ x: box.left, y: box.bottom }}
          what={null}
          currentId={id ?? undefined}
          sessionId={sessionId}
          defaultTitle={documentTitle}
          onPick={(picked) => {
            closePicker();
            note.open(picked.id);
          }}
          onCreate={(title) => {
            closePicker();
            void create(title);
          }}
          onClose={closePicker}
        />
      )}
    </div>
  );
};

export default PaperNotePanel;
