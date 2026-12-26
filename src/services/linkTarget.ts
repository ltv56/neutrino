import { readWikiLink } from '@/lib/wikilink';
import type { Document } from '@/types';
import { documentService } from './documents';
import { noteService } from './notes';

export type LinkTarget =
  | { kind: 'note'; id: string; title: string }
  | { kind: 'document'; id: string; title: string; page: number | null; highlightId: string | null };

/** `documentId` is preferred: a title can be shared or have had characters stripped. */
export async function findDocument(title: string, documentId?: string): Promise<Document | undefined> {
  const documents = await documentService.getAll();
  const wanted = title.toLowerCase();
  const withoutExt = wanted.replace(/\.(pdf|docx|txt)$/, '');
  return (
    documents.find((d) => d.id === documentId) ??
    documents.find((d) => d.title.toLowerCase() === wanted) ??
    documents.find((d) => d.title.toLowerCase() === withoutExt) ??
    documents.find((d) => d.title.toLowerCase() === `${wanted}.pdf`)
  );
}

/** What the inside of a [[link]] points at, or null when nothing has that name. */
export async function findLinkTarget(inner: string): Promise<LinkTarget | null> {
  const { title, page, highlightId, isDocument } = readWikiLink(inner);
  if (!isDocument) {
    const notes = await noteService.search(title);
    const note = notes.find((n) => n.title.toLowerCase() === title.toLowerCase());
    if (note) return { kind: 'note', id: note.id, title: note.title };
  }
  const document = await findDocument(title);
  return document ? { kind: 'document', id: document.id, title: document.title, page, highlightId } : null;
}

/** Opens it in the split pane. */
export function openLinkTarget(target: LinkTarget): void {
  const { id, title } = target;
  window.dispatchEvent(
    target.kind === 'note'
      ? new CustomEvent('open-note-split-view', { detail: { noteId: id, title } })
      : new CustomEvent('open-document-split-view', {
          detail: { documentId: id, title, page: target.page ?? 1, highlightId: target.highlightId },
        })
  );
}
