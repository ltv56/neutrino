import * as pdfjsLib from 'pdfjs-dist';
import { extractPagesFromPdf, type PdfDocumentLike } from '@/lib/pdfTextExtraction';
import { log } from '@/lib/logger';
import { documentPageService } from './documentPages';
import { pdfService } from './pdf';

const inFlight = new Map<string, Promise<boolean>>();

function ensurePdfWorker(): void {
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  }
}

async function runIndexing(
  documentId: string,
  existingPdf?: PdfDocumentLike
): Promise<boolean> {
  try {
    const firstPage = await documentPageService.getPage(documentId, 1);
    if (firstPage !== null) return false;

    if (existingPdf) {
      const pages = await extractPagesFromPdf(existingPdf);
      await documentPageService.savePages(documentId, pages);
      return true;
    }

    ensurePdfWorker();
    const serverPort = await pdfService.getServerPort();
    const url = `http://localhost:${serverPort}/documents/${documentId}`;
    const loadingTask = pdfjsLib.getDocument({
      url,
      rangeChunkSize: 65536,
      disableAutoFetch: true,
      disableStream: false,
      isEvalSupported: false,
      useSystemFonts: true,
    });

    const pdf = await loadingTask.promise;
    try {
      const pages = await extractPagesFromPdf(pdf);
      await documentPageService.savePages(documentId, pages);
      return true;
    } finally {
      await pdf.destroy().catch(() => {});
    }
  } catch (error) {
    log.warn('[pdfIndexing] Failed to index document pages:', documentId, error);
    return false;
  }
}

// Extract and store all page text for a PDF once; safe to call on import and open.
export function indexDocumentPages(
  documentId: string,
  existingPdf?: PdfDocumentLike
): Promise<boolean> {
  const existing = inFlight.get(documentId);
  if (existing) return existing;

  const task = runIndexing(documentId, existingPdf).finally(() => {
    inFlight.delete(documentId);
  });
  inFlight.set(documentId, task);
  return task;
}
