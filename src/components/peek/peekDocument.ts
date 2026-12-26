import { loadDocument, mountPage, renderPage } from '@/components/pdf/pagePreview';
import { anchorRects, type Rect } from '@/lib/highlightGeometry';
import { peekPage } from '@/lib/peek';
import { popupSize } from '@/lib/quoteView';
import { documentService, highlightService } from '@/services';
import { PeekMessage, type PeekContent, type PeekItem } from './peekItem';

// Undefined when the highlight is gone or was moved: the page is still worth showing
async function markedRects(documentId: string, page: number, highlightId: string): Promise<Rect[] | undefined> {
  const highlight = await highlightService.getById(highlightId).catch(() => null);
  if (highlight?.document_id !== documentId || highlight.page_number !== page) return undefined;
  const rects = anchorRects(highlight.position_data);
  return rects.length ? rects : undefined;
}

async function drawDocument(documentId: string, wantedPage: number, highlightId?: string): Promise<PeekContent> {
  const pdf = await loadDocument(documentId).catch((err: unknown) => {
    if (err instanceof Error && err.name === 'MissingPDFException') {
      throw new PeekMessage('The PDF file is missing from the library folder.');
    }
    throw err;
  });
  const page = peekPage(wantedPage, pdf.numPages);
  const rects = highlightId ? await markedRects(documentId, page, highlightId) : undefined;
  const key = `${documentId}:${page}${rects ? `@${highlightId}` : ''}`;
  const preview = await renderPage({ key, documentId, page, rects });
  const element = document.createElement('div');
  element.className = 'quote-peek-page peek-page';
  element.append(preview.canvas);
  return {
    detail: `p.${page}`,
    element,
    onMounted: () => {
      const fit = element.clientWidth / preview.focus.width;
      // one narrow column blown up to the card would outshout the note
      mountPage(element, preview, rects ? Math.min(fit, popupSize(window.innerHeight).maxZoom) : fit);
    },
  };
}

/** `target` is a document id, with "#<page>" for another page than the one being read and "@<highlight>" to mark it. */
export async function peekDocument(target: string): Promise<PeekItem> {
  const [documentId, page, highlightId] = target.split(/[#@]/);
  const { title, reading_progress } = await documentService.getById(documentId);
  return { title, draw: () => drawDocument(documentId, page ? Number(page) : reading_progress, highlightId) };
}
