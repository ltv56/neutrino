import { loadDocument, mountPage, renderPage } from '@/components/pdf/pagePreview';
import { peekPage } from '@/lib/peek';
import { documentService } from '@/services';
import { PeekMessage, type PeekContent, type PeekItem } from './peekItem';

async function drawDocument(documentId: string, readingProgress: number): Promise<PeekContent> {
  const pdf = await loadDocument(documentId).catch((err: unknown) => {
    if (err instanceof Error && err.name === 'MissingPDFException') {
      throw new PeekMessage('The PDF file is missing from the library folder.');
    }
    throw err;
  });
  const page = peekPage(readingProgress, pdf.numPages);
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

export async function peekDocument(documentId: string): Promise<PeekItem> {
  const { title, reading_progress } = await documentService.getById(documentId);
  return { title, draw: () => drawDocument(documentId, reading_progress) };
}
