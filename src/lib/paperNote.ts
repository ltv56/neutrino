interface NoteOfPaper {
  id: string;
  title: string;
  updated_at: string;
  document_id?: string;
}

/** The notes that link to a paper or were made for it, last changed first. */
export function notesOfPaper<T extends NoteOfPaper>(notes: T[], linkedIds: string[], documentId: string): T[] {
  const linked = new Set(linkedIds);
  return notes
    .filter((note) => note.document_id === documentId || linked.has(note.id))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** A title for a new note that no other note of the session has. */
export function freeTitle(name: string, taken: string[]): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Untitled';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

function readMap(saved: string | null): Map<string, unknown> {
  try {
    const value: unknown = JSON.parse(saved ?? 'null');
    if (value && typeof value === 'object' && !Array.isArray(value)) return new Map(Object.entries(value));
  } catch {
    // starts over
  }
  return new Map();
}

/** The note last used with a paper. */
export function paperNoteId(saved: string | null, documentId: string): string | null {
  const id = readMap(saved).get(documentId);
  return typeof id === 'string' ? id : null;
}

/** What to save after the note of a paper changed; null forgets it. */
export function withPaperNote(saved: string | null, documentId: string, noteId: string | null): string {
  const map = readMap(saved);
  if (noteId) map.set(documentId, noteId);
  else map.delete(documentId);
  return JSON.stringify(Object.fromEntries(map));
}
