import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { usePDFCache } from '@/contexts';
import { log } from '@/lib/logger';
import { documentService, indexDocumentPages, pdfService } from '@/services';
import type { Document } from '@/types';

// Configure PDF.js worker - use local worker from node_modules
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

/** Loads a document and its PDF. `onOpen` runs once the PDF is there, before `loading` ends; a new `onOpen` loads again. */
export function usePdfDocument(documentId: string, onOpen: (pdf: pdfjsLib.PDFDocumentProxy, doc: Document) => void) {
  const [document, setDocument] = useState<Document | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const { getDocument: getCachedDocument, addDocument: cacheDocument } = usePDFCache();
  /** Goes up with every load, so a late answer can tell that it is one. */
  const loadGenRef = useRef(0);

  const loadDocument = useCallback(async () => {
    if (!documentId) return;
    const gen = ++loadGenRef.current;

    try {
      setLoading(true);
      setError(null);

      // 1. Get document from database first (to get reading_progress)
      const doc = await documentService.getById(documentId);
      if (gen !== loadGenRef.current) return;

      if (!doc) {
        setError('Document not found');
        setLoading(false);
        return;
      }

      setDocument(doc);

      // Dispatch document activated event for LinksPanel
      const eventDetail = { documentId: doc.id };
      log.debug('[PDFViewer] Dispatching document-activated event:', eventDetail);

      // Set global state immediately (for LinksPanel to check on mount)
      window.__lastDocumentActivated = eventDetail;
      window.__lastNoteActivated = null;

      window.dispatchEvent(new CustomEvent('document-activated', {
        detail: eventDetail
      }));

      // Dispatch document open event
      window.dispatchEvent(new CustomEvent('pdf:document-open', {
        detail: { documentId: doc.id, title: doc.title }
      }));

      // Shared by the cached and freshly loaded paths
      const finishLoad = (pdf: pdfjsLib.PDFDocumentProxy) => {
        pdfDocRef.current = pdf;
        setTotalPages(pdf.numPages);
        onOpen(pdf, doc);
        setLoading(false);

        // Backfill page text for PDFs imported before page indexing existed
        void indexDocumentPages(documentId, pdf);
      };

      // 2. Check cache
      const cachedPdf = getCachedDocument(documentId);
      if (cachedPdf) {
        finishLoad(cachedPdf);
        return;
      }

      // 3. Ask where this instance serves; probing could reach another running one
      const pdfUrl = await pdfService.getFileUrl(documentId).catch((err: unknown) => {
        console.error('[PDF] PDF server is not running:', err);
        return null;
      });
      if (gen !== loadGenRef.current) return;
      if (!pdfUrl) {
        setError('PDF server not available. Please ensure the app is running.');
        setLoading(false);
        return;
      }

      // 4. Stream with Range support
      // Auto-adjust chunk size based on available memory
      // Default (5 PDFs): Use 64KB chunks for faster first page
      // High memory (10 PDFs): Use 64KB chunks for optimal speed
      const rangeChunkSize = 65536; // 64KB chunks

      const loadingTask = pdfjsLib.getDocument({
        url: pdfUrl,
        rangeChunkSize,            // 64KB chunks for optimal speed
        disableAutoFetch: true,     // Disable prefetch - load pages on-demand only
        disableStream: false,       // Enable streaming
        isEvalSupported: false,     // Disable eval for security
        useSystemFonts: true,       // Use system fonts when possible
      });

      const pdf = await loadingTask.promise;
      if (gen !== loadGenRef.current) {
        void pdf.destroy().catch(() => {});
        return;
      }

      // 5. Cache it, then store PDF and prepare to render
      finishLoad(cacheDocument(documentId, pdf));
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      console.error('Failed to load PDF:', err);
      // The address in the message holds the server's secret
      setError(err instanceof Error ? err.message.replace(/ while retrieving PDF ".*"/, '') : 'Failed to load PDF');
      setLoading(false);
    }
  }, [documentId, getCachedDocument, cacheDocument, onOpen]);

  useEffect(() => {
    const genRef = loadGenRef;
    return () => {
      genRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!documentId) {
      setError('No document ID provided');
      setLoading(false);
      return;
    }

    loadDocument();
  }, [documentId, loadDocument]);

  const getPdf = useCallback(() => pdfDocRef.current, []);
  const getLoad = useCallback(() => loadGenRef.current, []);

  return { document, totalPages, loading, error, getPdf, getLoad };
}
