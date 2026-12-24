import { invoke } from '@tauri-apps/api/core';
import { INBOX_CHANGED } from './inbox';
import { moveLinks } from './noteTitles';

interface NotePlace {
  session_id: string | null;
  folder_id: string | null;
  title: string;
  sorted_at: string | null;
}

interface MovedNote {
  session_title: string;
  title: string;
  from: NotePlace;
}

export const NOTE_MOVED = 'note-moved';

export interface NoteMoved {
  noteId: string;
  sessionId: string | null;
  title: string;
}

const announce = (detail: NoteMoved): void => {
  window.dispatchEvent(new CustomEvent<NoteMoved>(NOTE_MOVED, { detail }));
  // tabs and lists
  window.dispatchEvent(new CustomEvent('note-title-changed', { detail }));
  window.dispatchEvent(new Event(INBOX_CHANGED));
};

/** The note is moved by now: links that still have the old title are no reason to call it a failure. */
const relink = async (...args: Parameters<typeof moveLinks>): Promise<string[]> => {
  try {
    return await moveLinks(...args);
  } catch (err) {
    console.error('Failed to update links to a moved note:', err);
    return [];
  }
};

/** Moves a note to another session. It gets a new title when that session has a note with the same one. */
export async function moveNote(noteId: string, sessionId: string): Promise<{ session: string; undo: () => Promise<void> }> {
  const { session_title: session, title, from } = await invoke<MovedNote>('move_note', { noteId, sessionId });
  announce({ noteId, sessionId, title });
  const linked = title === from.title ? [] : await relink(from.session_id, noteId, from.title, title);

  const undo = async (): Promise<void> => {
    const back = await invoke<string>('put_note_back', { noteId, place: from, movedTitle: title });
    announce({ noteId, sessionId: from.session_id, title: back });
    // without a new title nothing was changed there, but the user can have renamed the note since
    if (back !== title) await relink(from.session_id, noteId, title, back, title === from.title ? undefined : linked);
  };
  return { session, undo };
}
