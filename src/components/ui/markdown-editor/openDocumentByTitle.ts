import { findDocument, openLinkTarget } from '@/services/linkTarget';

/** Opens a document in the split pane; false when no title matches. */
export async function openDocumentByTitle(
  title: string,
  page: number,
  highlightId: string | null,
  documentId?: string
): Promise<boolean> {
  const document = await findDocument(title, documentId);
  if (!document) return false;
  openLinkTarget({ kind: 'document', id: document.id, title: document.title, page, highlightId });
  return true;
}
