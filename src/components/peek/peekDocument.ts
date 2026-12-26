import { loadDocument, mountPage, renderPage } from '@/components/pdf/pagePreview';
import { peekPage } from '@/lib/peek';
import { documentService } from '@/services';
import { PeekMessage, type PeekContent, type PeekItem } from './peekItem';

async function drawDocument(documentId: string, wantedPage: number): Promise<PeekContent> {
  const pdf = await loadDocument(documentId).catch((err: unknown) => {
    if (err instanceof Error && err.name === 'MissingPDFException') {
      throw new PeekMessage('The PDF file is missing from the library folder.');
    }
    throw err;
  });
  const page = peekPage(wantedPage, pdf.numPages);
  const preview = await renderPage({ key: `${documentId}:${page}`, documentId, page });
  const element = document.createElement('div');
  element.className = 'quote-peek-page peek-page';
  element.append(preview.canvas);
  return {
    detail: `p.${page}`,
    element,
    onMounted: () => mountPage(element, preview, element.clientWidth / preview.focus.width),
  };
}

/** `target` is a document id, with "#<page>" to show another page than the one being read. */
export async function peekDocument(target: string): Promise<PeekItem> {
  const [documentId, page] = target.split('#');
  const { title, reading_progress } = await documentService.getById(documentId);
  return { title, draw: () => drawDocument(documentId, page ? Number(page) : reading_progress) };
}
