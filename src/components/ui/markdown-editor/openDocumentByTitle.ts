import { documentService } from '@/services';

/** Opens the document a wiki link names in the split pane; false when no title matches. */
export async function openDocumentByTitle(
  targetTitle: string,
  page: number | undefined,
  highlightId: string | null,
  documentId?: string // preferred: a title can be shared or have had characters stripped
): Promise<boolean> {
  const documents = await documentService.getAll();
  const wanted = targetTitle.toLowerCase();
  const withoutExt = wanted.replace(/\.(pdf|docx|txt)$/, '');
  const match =
    documents.find((d) => d.id === documentId) ??
    documents.find((d) => d.title.toLowerCase() === wanted) ??
    documents.find((d) => d.title.toLowerCase() === withoutExt) ??
    documents.find((d) => d.title.toLowerCase() === `${wanted}.pdf`);
  if (!match) return false;
  window.dispatchEvent(
    new CustomEvent('open-document-split-view', {
      detail: { documentId: match.id, title: match.title, page, highlightId },
    })
  );
  return true;
}
