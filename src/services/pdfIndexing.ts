import * as pdfjsLib from 'pdfjs-dist';
import { toTextItems } from '@/lib/citations/fromPdf';
import { paperTitle } from '@/lib/citations/library';
import { linesOf } from '@/lib/citations/lines';
import { referenceKeys } from '@/lib/citations/sameWork';
import { extractPagesFromPdf, type PdfDocumentLike } from '@/lib/pdfTextExtraction';
import { log } from '@/lib/logger';
import { loadCitations, type CitingPdf } from './citations';
import { documentPageService } from './documentPages';
import { paperService } from './papers';
import { pdfService } from './pdf';

export type IndexedPdf = PdfDocumentLike & CitingPdf;

const inFlight = new Map<string, Promise<boolean>>();

function ensurePdfWorker(): void {
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  }
}

async function withPdf(documentId: string, run: (pdf: IndexedPdf) => Promise<void>): Promise<void> {
  ensurePdfWorker();
  const pdf = await pdfjsLib.getDocument({
    url: await pdfService.getFileUrl(documentId),
    rangeChunkSize: 65536,
    disableAutoFetch: true,
    disableStream: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  try {
    await run(pdf);
  } finally {
    await pdf.destroy().catch(() => {});
  }
}

/** Papers are matched by the title printed on them: the name in the library is often a file name. */
async function savePaperTitle(documentId: string, pdf: PdfDocumentLike): Promise<void> {
  try {
    const page = await pdf.getPage(1);
    const { items } = await page.getTextContent();
    const info = (await pdf.getMetadata?.().catch(() => null))?.info ?? {};
    const inFile = 'Title' in info && typeof info.Title === 'string' ? info.Title : null;
    await paperService.setTitle(documentId, paperTitle(linesOf({ items: toTextItems(items), links: [] }, 1), inFile));
    window.dispatchEvent(new CustomEvent('papers-updated'));
  } catch (error) {
    log.warn('[pdfIndexing] Failed to read the title of a paper:', documentId, error);
  }
}

async function saveReferences(documentId: string, pdf: CitingPdf): Promise<void> {
  try {
    const { references } = await loadCitations(documentId, pdf);
    await paperService.saveReferences(documentId, references.map(({ text }) => ({ text, keys: referenceKeys(text) })));
    window.dispatchEvent(new CustomEvent('references-updated'));
  } catch (error) {
    log.warn('[pdfIndexing] Failed to read the references of a paper:', documentId, error);
  }
}

async function runIndexing(
  documentId: string,
  existingPdf?: IndexedPdf
): Promise<boolean> {
  try {
    const firstPage = await documentPageService.getPage(documentId, 1);
    if (firstPage !== null) return false;

    const index = async (pdf: IndexedPdf): Promise<void> => {
      await documentPageService.savePages(documentId, await extractPagesFromPdf(pdf));
      await savePaperTitle(documentId, pdf);
      await saveReferences(documentId, pdf);
    };
    await (existingPdf ? index(existingPdf) : withPdf(documentId, index));
    return true;
  } catch (error) {
    log.warn('[pdfIndexing] Failed to index document pages:', documentId, error);
    return false;
  }
}

/** For papers from an imported export, or added before the app read titles and references. One at a time, to stay out of the way. */
export async function readMissingPaperFacts(): Promise<void> {
  const papers = await paperService.list().catch((error: unknown) => {
    log.warn('[pdfIndexing] Failed to list papers:', error);
    return [];
  });
  for (const { id, paper_title, reference_count } of papers) {
    if (paper_title !== null && reference_count !== null) continue;
    // an imported export brings PDFs whose text was never read
    if (await indexDocumentPages(id)) continue;
    await withPdf(id, async (pdf) => {
      if (paper_title === null) await savePaperTitle(id, pdf);
      if (reference_count === null) await saveReferences(id, pdf);
    }).catch((error: unknown) => {
      log.warn('[pdfIndexing] Failed to open a paper to read it:', id, error);
    });
  }
}

// Extract and store all page text for a PDF once; safe to call on import and open.
export function indexDocumentPages(
  documentId: string,
  existingPdf?: IndexedPdf
): Promise<boolean> {
  const existing = inFlight.get(documentId);
  if (existing) return existing;

  const task = runIndexing(documentId, existingPdf).finally(() => {
    inFlight.delete(documentId);
  });
  inFlight.set(documentId, task);
  return task;
}
