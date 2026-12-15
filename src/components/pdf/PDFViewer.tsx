import React, { useId, useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { TextLayer } from 'pdfjs-dist';
import { documentService, documentPositionTracker, indexDocumentPages, pdfService } from '@/services';
import { tabPositionTracker } from '@/services/tabPositionTracker';
import type { Document } from '@/types';
import { usePDFCache } from '@/contexts';
import HighlightOverlay from './HighlightOverlay';
import PDFToolbar from './PDFToolbar';
import { useHighlights } from '@/hooks/useHighlights';
import { useLinkCount } from '@/hooks/useLinkCount';
import { useTextSelection } from '@/hooks/useTextSelection';
import { ZOOM_STEP, MIN_ZOOM, MAX_ZOOM } from '@/constants/pdfZoom';
import { COMMENT_COLUMN_WIDTH, COMMENT_COLUMN_MIN_CONTAINER, COMMENT_FIT_MIN_CONTAINER } from '@/constants/comments';
import CommentColumn from './CommentColumn';
import { countComments, hasComment } from '@/lib/comments';
import BacklinksSlidePanel from '@/components/links/BacklinksSlidePanel';
import { useExitFade, type ExitOptions } from '@/lib/useExitFade';
import SelectionToolbar from './SelectionToolbar';
import { usePdfKeyboardShortcuts } from '@/hooks/usePdfKeyboardShortcuts';
import { usePdfReadingProgress } from '@/hooks/usePdfReadingProgress';
import { usePdfJumpEvents } from '@/hooks/usePdfJumpEvents';
import { chooseStartPage, type OpenAt } from '@/lib/pdfStartPage';
import { formatQuoteBlock } from '@/lib/quoteToNote';
import { setVisiblePage } from '@/lib/visiblePages';
import { appendToNote } from '@/lib/clipboardInsert';
import { highlightService, noteService, noteLinkService } from '@/services';
import { useToast } from '@/contexts/ToastContext';
import { useSessionsContext } from '@/hooks/sessions/useSessionsContext';
import { currentTarget, findTarget, removeBlock } from '@/lib/noteTargets';
import type { Highlight } from '@/types/highlight';
import QuoteTargetDialog from './QuoteTargetDialog';
import { log } from '../../lib/logger';

// Configure PDF.js worker - use local worker from node_modules
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

/**
 * PDF Viewer with optimized memory usage:
 *
 * Two-level cache strategy (similar to Chrome/Firefox):
 * 1. Document Cache: 5-10 PDF documents (lightweight metadata only)
 * 2. Page Cache: 20 rendered pages with auto-cleanup (LRU eviction)
 *
 * Memory optimizations:
 * - disableAutoFetch: Load pages on-demand only (no prefetch)
 * - Page cleanup: Old pages automatically destroyed when cache full
 * - Canvas reuse: Single canvas for all renders
 * - Streaming: 64KB chunks with HTTP Range requests
 *
 * Result: ~70% less memory vs naive approach
 */

const COMMENTS_OPEN_KEY = 'neutrino.commentsOpen';
// Below this width the Links panel covers the PDF instead of docking beside it.
const DOCK_MIN_WIDTH = 640;
// The Links panel slides in for 340ms; the page is re-fitted after it, so the slide is not stalled by the render.
const PANEL_SETTLE_MS = 360;
// The comment column fades out when the Links panel takes its room, as it fades back in when the panel closes.
const COLUMN_EXIT: ExitOptions = { overlay: true };

const syncNoteLinks = (noteId: string, content: string): Promise<void> =>
  noteLinkService
    .syncLinks(noteId, noteLinkService.parseLinks(content))
    .catch((err) => console.error('Failed to sync note links:', err));

// A note no editor has open: write it and keep its links in step, as the editor's save would
const saveClosedNote = async (noteId: string, title: string, content: string): Promise<void> => {
  await noteService.update(noteId, title, content);
  await syncNoteLinks(noteId, content);
};

interface Quote {
  markdown: string;
  highlight: Highlight;
  anchor: { x: number; y: number };
  // set when moving an added quote: it stays in that note until another one is picked
  from?: { noteId: string; title: string; box: DOMRect; takeBack: () => Promise<void> };
}

interface PDFViewerProps {
  documentId: string;
  tabId: string; // Tab ID for position tracking
  openAt?: OpenAt; // Optional - the page a link asked for
  initialScrollPosition?: number; // Optional - scroll position to restore
  isFocused?: boolean; // Only the focused split pane handles keyboard navigation
}

const toast = (type: 'info' | 'error', message: string): void => {
  window.dispatchEvent(new CustomEvent('app:toast', { detail: { type, message } }));
};

const PDFViewer: React.FC<PDFViewerProps> = ({ documentId, tabId, openAt, initialScrollPosition, isFocused = true }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const renderGenRef = useRef(0);
  const lastContainerSizeRef = useRef({ width: 0, height: 0 });

  const [document, setDocument] = useState<Document | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoomMode, setZoomMode] = useState<'fit-page' | 'fit-width' | 'manual'>('fit-page');
  const [manualZoom, setManualZoom] = useState(1.0);
  const [needsRender, setNeedsRender] = useState(false);
  const [canvasDimensions, setCanvasDimensions] = useState({ width: 0, height: 0 });
  const [currentScale, setCurrentScale] = useState(1.0); // Track current viewport scale
  const [isBacklinksPanelOpen, setIsBacklinksPanelOpen] = useState(false);
  const panelSettleRef = useRef(0);
  useEffect(() => {
    panelSettleRef.current = performance.now() + PANEL_SETTLE_MS;
  }, [isBacklinksPanelOpen]);
  const columnExitRef = useExitFade<HTMLDivElement>(undefined, COLUMN_EXIT);
  const [isTextLayerReady, setIsTextLayerReady] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(() => {
    try {
      return window.localStorage.getItem(COMMENTS_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [canDockLinks, setCanDockLinks] = useState(true);
  const [floatAll, setFloatAll] = useState(false);
  // narrow viewer: the comments button shrinks the page so the column fits beside it
  const [fitColumn, setFitColumn] = useState(false);
  const linkCount = useLinkCount(documentId, 'document');

  const viewerId = useId();
  useEffect(() => {
    if (loading || !documentId) return;
    setVisiblePage(viewerId, { documentId, page: currentPage });
  }, [viewerId, documentId, currentPage, loading]);
  useEffect(() => () => setVisiblePage(viewerId, null), [viewerId]);

  useEffect(() => {
    setFloatAll(false);
  }, [currentPage]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => setCanDockLinks(el.clientWidth >= DOCK_MIN_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setContainerWidth(w);
      setContainerHeight(h);
      const prev = lastContainerSizeRef.current;
      const changed = prev.width !== 0 && (prev.width !== w || prev.height !== h);
      lastContainerSizeRef.current = { width: w, height: h };
      if (changed && zoomMode !== 'manual') {
        const wait = panelSettleRef.current - performance.now();
        if (settleTimer !== null) clearTimeout(settleTimer);
        if (wait > 0) settleTimer = setTimeout(() => setNeedsRender(true), wait);
        else setNeedsRender(true);
      }
    };
    const observer = new ResizeObserver(() => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(sync);
    });
    observer.observe(el);
    sync();
    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleTimer !== null) clearTimeout(settleTimer);
    };
  }, [loading, zoomMode]);

  const { textSelection, clearTextSelection } = useTextSelection({
    textLayerRef,
    currentPage,
    isTextLayerReady,
  });

  const {
    highlights,
    activeId,
    cardPulse,
    anchorPulse,
    activateFromAnchor,
    activateFromCard,
    pulseHighlight,
    editingId,
    startEdit,
    cancelEdit,
    setEditingDraft,
    createFromSelection,
    saveNote,
    deleteHighlight,
  } = useHighlights({
    documentId,
    currentPage,
    currentScale,
    canvasRef,
    textSelection,
    clearTextSelection,
  });

  // Reset textLayer ready flag when page changes
  useEffect(() => {
    setIsTextLayerReady(false);
  }, [currentPage]);

  const hasPageComments = highlights.some((h) => h.id === editingId || hasComment(h));

  // PDF Cache
  const { getDocument: getCachedDocument, setDocument: cacheDocument, getPage: getCachedPage, setPage: cachePage } = usePDFCache();

  const renderPage = useCallback(async (pdf: pdfjsLib.PDFDocumentProxy, pageNumber: number) => {
    const gen = ++renderGenRef.current;

    // Cancel previous render if still running
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    let page = getCachedPage(documentId, pageNumber);

    if (!page) {
      // Load page from PDF
      page = await pdf.getPage(pageNumber);
      if (gen !== renderGenRef.current) return;
      // Cache the page
      cachePage(documentId, pageNumber, page);
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    const textLayer = textLayerRef.current;
    if (!canvas || !container || gen !== renderGenRef.current) return;

    const context = canvas.getContext('2d');
    if (!context) return;
    // Calculate scale to fit page in container (Figma-style: full height, nav bar overlays)
    const containerHeight = container.clientHeight;
    const containerWidth = container.clientWidth;

    // Get page dimensions at scale 1.0
    const baseViewport = page.getViewport({ scale: 1.0 });

    // Calculate scale based on zoom mode
    const verticalPadding = 32; // Top + bottom padding (p-4 = 16px each)
    const availableHeight = containerHeight - verticalPadding;
    const scaleToFitHeight = availableHeight / baseViewport.height;
    // Wide viewers keep room for the comment column only when the page has comments to show.
    const reserveColumn =
      commentsOpen && hasPageComments && (containerWidth >= COMMENT_COLUMN_MIN_CONTAINER || fitColumn);
    const columnReserve = reserveColumn ? COMMENT_COLUMN_WIDTH : 0;
    const scaleToFitWidth = (containerWidth - 64 - columnReserve) / baseViewport.width;

    let finalScale: number;
    if (zoomMode === 'manual') {
      finalScale = manualZoom;
    } else if (zoomMode === 'fit-width') {
      finalScale = scaleToFitWidth;
    } else {
      // fit-page: fit both dimensions
      finalScale = Math.min(scaleToFitHeight, scaleToFitWidth);
    }

    const viewport = page.getViewport({ scale: finalScale });
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    // Draw off screen and swap when done: resizing the visible canvas first would flash it white
    const buffer = window.document.createElement('canvas');
    buffer.width = Math.floor(viewport.width * dpr);
    buffer.height = Math.floor(viewport.height * dpr);
    const bufferContext = buffer.getContext('2d');
    if (!bufferContext) return;

    const renderContext = {
      canvasContext: bufferContext,
      viewport: viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
    };

    renderTaskRef.current = page.render(renderContext);

    try {
      await renderTaskRef.current.promise;
      if (gen !== renderGenRef.current) return;
      renderTaskRef.current = null;

      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      context.drawImage(buffer, 0, 0);
      canvas.classList.add('pdf-page-shown');
      // Store CSS canvas dimensions and current scale for highlight overlay
      setCanvasDimensions({ width: viewport.width, height: viewport.height });
      setCurrentScale(finalScale);

      // Render text layer using PDF.js built-in TextLayer class
      if (textLayer) {
        try {
          // Clear previous content and set dimensions to match viewport
          textLayer.innerHTML = '';
          textLayer.style.width = `${viewport.width}px`;
          textLayer.style.height = `${viewport.height}px`;
          textLayer.style.setProperty('--scale-factor', viewport.scale.toString());

          const textContent = await page.getTextContent();

          if (!textContent || !textContent.items || textContent.items.length === 0) {
            console.warn('[PDFViewer] No text content available for this page');
            return;
          }

          // Use PDF.js built-in TextLayer class
          const pdfTextLayer = new TextLayer({
            textContentSource: textContent,
            viewport: viewport,
            container: textLayer,
          });

          await pdfTextLayer.render();

          const endOfContent = window.document.createElement('div');
          endOfContent.className = 'endOfContent';
          textLayer.append(endOfContent);

          // Set textLayer ready flag
          setIsTextLayerReady(true);

          // Debug: log span dimensions
          const spans = Array.from(textLayer.querySelectorAll('span')).slice(0, 3);
          log.debug('[PDFViewer] Text layer rendered:', {
            spanCount: textLayer.querySelectorAll('span').length,
            firstThreeSpans: spans.map((span, i) => {
              const el = span as HTMLElement;
              return {
                index: i,
                text: span.textContent?.substring(0, 15),
                styles: {
                  left: el.style.left,
                  top: el.style.top,
                  width: el.style.width,
                  height: el.style.height,
                  fontSize: el.style.fontSize,
                  transform: el.style.transform
                },
                computed: {
                  width: el.offsetWidth,
                  height: el.offsetHeight,
                  boundingBox: el.getBoundingClientRect()
                }
              };
            })
          });
        } catch (textLayerError) {
          console.error('[PDFViewer] Text layer rendering error:', textLayerError);
        }
      }
    } catch (err: unknown) {
      // Ignore cancellation errors
      if (err && typeof err === 'object' && 'name' in err && err.name !== 'RenderingCancelledException') {
        console.error('Render error:', err);
      }
    }
  }, [zoomMode, manualZoom, commentsOpen, hasPageComments, fitColumn, documentId, getCachedPage, cachePage]);

  // The backend knows which port it bound; probing could reach another running instance
  const getServerPort = useCallback(async (): Promise<number | null> => {
    try {
      return await pdfService.getServerPort();
    } catch (err) {
      console.error('[PDF] PDF server is not running:', err);
      return null;
    }
  }, []);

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
        const startPage = chooseStartPage({ openAt, readingProgress: doc.reading_progress, numPages: pdf.numPages });
        setCurrentPage(startPage);
        setLoading(false);
        setNeedsRender(true);

        if (tabId) {
          tabPositionTracker.updatePosition(tabId, { currentPage: startPage });
        }

        window.dispatchEvent(new CustomEvent('pdf:page-change', {
          detail: { documentId, pageNumber: startPage, documentTitle: doc.title }
        }));

        // Backfill page text for PDFs imported before page indexing existed
        void indexDocumentPages(documentId, pdf);
      };

      // 2. Check cache
      const cachedPdf = getCachedDocument(documentId);
      if (cachedPdf) {
        finishLoad(cachedPdf);
        return;
      }

      // 3. Auto-detect HTTP server port
      const serverPort = await getServerPort();
      if (gen !== loadGenRef.current) return;
      if (!serverPort) {
        setError('PDF server not available. Please ensure the app is running.');
        setLoading(false);
        return;
      }

      // 4. Use HTTP server for true streaming with Range support
      const pdfUrl = `http://localhost:${serverPort}/documents/${documentId}`;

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

      // 4. Cache the loaded PDF
      cacheDocument(documentId, pdf);

      // 5. Store PDF and prepare to render
      finishLoad(pdf);
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      console.error('Failed to load PDF:', err);
      setError(err instanceof Error ? err.message : 'Failed to load PDF');
      setLoading(false);
    }
  }, [documentId, getCachedDocument, cacheDocument, getServerPort, tabId, openAt]);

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

    // Cleanup on unmount
    return () => {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }
    };
  }, [documentId, loadDocument]);

  // Render page when canvas is ready and we have a PDF to render
  useEffect(() => {
    if (needsRender && pdfDocRef.current && canvasRef.current) {
      renderPage(pdfDocRef.current, currentPage);
      setNeedsRender(false);
    }
  }, [needsRender, currentPage, renderPage]);

  // Page navigation handlers
  const goToPage = useCallback((pageNum: number) => {
    if (pageNum >= 1 && pageNum <= totalPages && pdfDocRef.current) {
      setCurrentPage(pageNum);
      setNeedsRender(true);

      // Update centralized tracker immediately (single source of truth)
      if (document) {
        documentPositionTracker.setPage(document.id, pageNum);
      }

      // Track position for tab restore
      if (tabId) {
        tabPositionTracker.updatePosition(tabId, {
          currentPage: pageNum,
        });
      }

      // Dispatch page change event for context tracking
      if (document) {
        window.dispatchEvent(new CustomEvent('pdf:page-change', {
          detail: {
            documentId: document.id,
            pageNumber: pageNum,
            documentTitle: document.title
          }
        }));
      }
    }
  }, [totalPages, tabId, document]);

  const goToPreviousPage = useCallback(() => {
    if (currentPage > 1) {
      goToPage(currentPage - 1);
    }
  }, [currentPage, goToPage]);

  const goToNextPage = useCallback(() => {
    if (currentPage < totalPages) {
      goToPage(currentPage + 1);
    }
  }, [currentPage, totalPages, goToPage]);

  const zoomIn = useCallback(() => {
    const base = zoomMode === 'manual' ? manualZoom : currentScale;
    setZoomMode('manual');
    setManualZoom(Math.min(Math.round((base + ZOOM_STEP) * 100) / 100, MAX_ZOOM));
    setNeedsRender(true);
  }, [zoomMode, manualZoom, currentScale]);

  const zoomOut = useCallback(() => {
    const base = zoomMode === 'manual' ? manualZoom : currentScale;
    setZoomMode('manual');
    setManualZoom(Math.max(Math.round((base - ZOOM_STEP) * 100) / 100, MIN_ZOOM));
    setNeedsRender(true);
  }, [zoomMode, manualZoom, currentScale]);

  const fitToPage = useCallback(() => {
    setZoomMode('fit-page');
    setNeedsRender(true);
  }, []);

  const fitToWidth = useCallback(() => {
    setZoomMode('fit-width');
    setNeedsRender(true);
  }, []);

  const setZoomLevel = useCallback((level: number) => {
    setZoomMode('manual');
    setManualZoom(level);
    setNeedsRender(true);
  }, []);

  usePdfKeyboardShortcuts({ isFocused, containerRef, goToPreviousPage, goToNextPage, zoomIn, zoomOut, fitToPage });
  // page 1 before the document has loaded is not a position: saving it would wipe the real one
  usePdfReadingProgress(!loading && !error && document?.id === documentId ? documentId : undefined, currentPage);
  usePdfJumpEvents(documentId, goToPage, pulseHighlight);

  const [pendingQuote, setPendingQuote] = useState<Quote | null>(null);
  const { currentSession } = useSessionsContext();
  const { success: showSuccess } = useToast();

  const cancelQuote = useCallback(() => {
    if (!pendingQuote) return;
    setPendingQuote(null);
    if (pendingQuote.from) return; // closing a move changes nothing
    void navigator.clipboard.writeText(pendingQuote.markdown).catch(() => {});
    toast('info', 'Quote copied to clipboard');
  }, [pendingQuote]);

  // Writes the quote into a note that is not open, then shows it beside the PDF
  const addQuote = useCallback(
    async (quote: Quote, target: { id: string } | { newTitle: string }): Promise<boolean> => {
      const { markdown, highlight } = quote;
      const highlightId = highlight.id;
      try {
        let noteId: string;
        let title: string;
        const open = 'id' in target ? findTarget(target.id) : undefined;
        if (open) {
          open.insert(markdown);
          noteId = open.id;
          title = open.title();
        } else if ('id' in target) {
          const note = await noteService.getById(target.id);
          if (!note) throw new Error('note not found');
          ({ id: noteId, title } = note);
          await saveClosedNote(noteId, title, appendToNote(note.content, `${markdown}\n`));
        } else {
          const note = await noteService.create(currentSession?.id ?? null, null, null, target.newTitle, `${markdown}\n`);
          ({ id: noteId, title } = note);
          await syncNoteLinks(noteId, `${markdown}\n`);
          window.dispatchEvent(new CustomEvent('note-created', { detail: { noteId } }));
        }
        // the text is in the note by now, so a failed link must not report the save as failed
        await highlightService
          .linkToNote(highlightId, noteId)
          .catch(() => toast('error', `Added to ${title}, but the highlight is not linked to it`));
        window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }));

        // The note may have been opened or closed since, so look it up again
        const takeBack = async (): Promise<void> => {
          const now = findTarget(noteId);
          if (now) {
            if (!now.remove(markdown)) throw new Error('quote was edited');
            return;
          }
          const note = await noteService.getById(noteId);
          const rest = note && removeBlock(note.content, markdown);
          if (!note || rest === null) throw new Error('quote was edited');
          await saveClosedNote(noteId, note.title, rest);
        };
        const failed = (): void => toast('error', `Could not undo: the quote in ${title} was changed`);
        showSuccess(open ? `Added to ${title}` : 'Added to', 8000, [
          // a closed note: its name is the way to open it
          ...(open
            ? []
            : [{ label: title, inline: true, onClick: () => window.dispatchEvent(new CustomEvent('open-note-split-view', { detail: { noteId, title } })) }]),
          { label: 'Undo', onClick: () => void takeBack().then(() => deleteHighlight(highlight, { undoable: false }))
            .then(() => window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId } }))).catch(failed) },
          // the toast grows into the picker, so it opens where Change was clicked
          { label: 'Change', onClick: (box: DOMRect) => setPendingQuote({ ...quote, from: { noteId, title, box, takeBack } }) },
        ]);
        return true;
      } catch (err) {
        console.error('Failed to add quote to note:', err);
        void navigator.clipboard.writeText(markdown).catch(() => {});
        toast('error', 'Could not save to the note, quote copied instead');
        return false;
      }
    },
    [currentSession?.id, showSuccess, deleteHighlight]
  );

  const sendQuote = (target: { id: string } | { newTitle: string }): void => {
    if (!pendingQuote) return;
    const { from } = pendingQuote;
    setPendingQuote(null);
    // added to the new note first, so a failure leaves the quote where it was
    void addQuote(pendingQuote, target).then(async (added) => {
      if (!added || !from) return;
      try {
        await from.takeBack();
        window.dispatchEvent(new CustomEvent('links-updated', { detail: { noteId: from.noteId } }));
      } catch {
        toast('error', `Added, but it is still in ${from.title} too`);
      }
    });
  };

  const handleQuoteToNote = useCallback(
    async (choose: boolean) => {
      const quoteText = textSelection?.text;
      const docTitle = document?.title;
      if (!quoteText || !docTitle) return;

      // Read before creating the highlight, which clears the selection
      const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
      const anchor = { x: rect?.left ?? window.innerWidth / 2, y: rect?.bottom ?? 120 };
      const note = choose ? undefined : currentTarget();

      const created = await createFromSelection();
      if (!created) return;

      const quote = { markdown: formatQuoteBlock(quoteText, docTitle, created.page_number, created.id), highlight: created, anchor };
      if (note) void addQuote(quote, { id: note.id });
      else setPendingQuote(quote);
    },
    [textSelection, document, createFromSelection, addQuote]
  );

  // Restore scroll position on mount
  useEffect(() => {
    if (!initialScrollPosition || !containerRef.current) return;

    const scrollHeight = containerRef.current.scrollHeight;
    const scrollTop = initialScrollPosition * scrollHeight;
    containerRef.current.scrollTop = scrollTop;
  }, [initialScrollPosition]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-secondary loading-late">Loading PDF...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-red-500">Error: {error}</div>
      </div>
    );
  }

  // +1: a page fitted next to the column can come out a fraction of a pixel too wide
  const wide = containerWidth + 1 >= canvasDimensions.width + 64 + COMMENT_COLUMN_WIDTH;
  const showColumn = commentsOpen && hasPageComments && wide;
  // A card shows on its own when it is the active (or edited) one, even with the column closed
  const activeCardVisible = highlights.some(
    (h) => h.id === editingId || (h.id === activeId && hasComment(h))
  );
  const commentsVisible = showColumn || (!wide && floatAll) || activeCardVisible;

  const persistCommentsOpen = (next: boolean) => {
    if (next === commentsOpen) return;
    setCommentsOpen(next);
    setNeedsRender(true);
    try {
      window.localStorage.setItem(COMMENTS_OPEN_KEY, String(next));
    } catch {
      // storage is only a convenience
    }
  };

  const toggleComments = () => {
    if (editingId) return;
    if (commentsVisible) {
      if (fitColumn) {
        setFitColumn(false);
        setNeedsRender(true);
      } else if (wide) persistCommentsOpen(false);
      setFloatAll(false);
      activateFromCard(null);
    } else if (wide) {
      persistCommentsOpen(true);
    } else if (containerWidth >= COMMENT_FIT_MIN_CONTAINER) {
      // shrink the page to make room; a manual zoom would keep it too wide
      if (zoomMode === 'manual') setZoomMode('fit-page');
      persistCommentsOpen(true);
      setFitColumn(true);
      setNeedsRender(true);
    } else {
      setFloatAll(true);
    }
  };

  const commentColumn = (mode: 'column' | 'overlay') => (
    <CommentColumn
      highlights={highlights}
      currentScale={currentScale}
      mode={mode}
      pageWidth={canvasDimensions.width}
      pageHeight={canvasDimensions.height}
      showAll={mode === 'overlay' && !wide && floatAll}
      // A page that fits the viewer has no scrolling, so the column can stack from the top.
      pack={canvasDimensions.height <= containerHeight}
      activeId={activeId}
      editingId={editingId}
      onActivate={activateFromCard}
      pulse={cardPulse}
      onStartEdit={startEdit}
      onSave={saveNote}
      onCancel={cancelEdit}
      onDraftChange={setEditingDraft}
      onDelete={deleteHighlight}
    />
  );

  return (
    <div ref={rootRef} className="relative flex h-full overflow-hidden">
      <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden">
        {/* Scrollable canvas area */}
        {/* stable gutter: a scrollbar showing up must not shrink the width the column check uses */}
        <div ref={containerRef} className="flex-1 min-h-0 overflow-auto p-4" style={{ scrollbarGutter: 'stable' }}>
          <div className="min-h-full flex items-center">
            <div className="flex items-start" style={{ margin: '0 auto' }}>
              <div
                style={{
                  position: 'relative',
                  flexShrink: 0,
                  padding: '0 16px',
                }}
              >
                <canvas
                  ref={canvasRef}
                  className="shadow-lg"
                  style={{
                    backgroundColor: 'white',
                    display: 'block'
                  }}
                />
                {/* Text layer for text selection */}
                <div
                  ref={textLayerRef}
                  className="textLayer text-selectable"
                />
                {/* Highlight overlay */}
                <HighlightOverlay
                  highlights={highlights}
                  canvasWidth={canvasDimensions.width}
                  canvasHeight={canvasDimensions.height}
                  currentScale={currentScale}
                  onHighlightClick={(h) => startEdit(h.id)}
                  onAnchorActivate={(h) => activateFromAnchor(h.id)}
                  activeId={activeId}
                  anchorPulse={anchorPulse}
                  onHighlightDelete={deleteHighlight}
                />

                {/* Text selection toolbar */}
                {textSelection && (
                  <SelectionToolbar
                    position={textSelection.position}
                    pageWidth={canvasDimensions.width}
                    onHighlight={() => void createFromSelection()}
                    onComment={() => void createFromSelection('comment')}
                    onQuoteToNote={(choose) => void handleQuoteToNote(choose)}
                  />
                )}
                {!showColumn && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 16,
                      width: canvasDimensions.width,
                      height: canvasDimensions.height,
                      pointerEvents: 'none',
                      zIndex: 1000,
                    }}
                  >
                    {commentColumn('overlay')}
                  </div>
                )}
                {showColumn && (containerWidth - canvasDimensions.width) / 2 >= COMMENT_COLUMN_WIDTH + 16 && (
                  <div
                    ref={columnExitRef}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 'calc(100% + 4px)',
                      width: COMMENT_COLUMN_WIDTH,
                      height: canvasDimensions.height,
                    }}
                  >
                    {commentColumn('column')}
                  </div>
                )}
              </div>
              {showColumn && (containerWidth - canvasDimensions.width) / 2 < COMMENT_COLUMN_WIDTH + 16 && (
                <div ref={columnExitRef} style={{ position: 'relative', width: COMMENT_COLUMN_WIDTH, height: canvasDimensions.height, flexShrink: 0 }}>
                  {commentColumn('column')}
                </div>
              )}
            </div>
          </div>
        </div>

        <PDFToolbar
          zoomMode={zoomMode}
          manualZoom={manualZoom}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onFitPage={fitToPage}
          onFitWidth={fitToWidth}
          onSetZoomLevel={setZoomLevel}
          isBacklinksOpen={isBacklinksPanelOpen}
          linkCount={linkCount}
          onToggleBacklinks={() => setIsBacklinksPanelOpen(!isBacklinksPanelOpen)}
          commentsOpen={commentsVisible}
          commentCount={countComments(highlights)}
          onToggleComments={toggleComments}
          currentPage={currentPage}
          totalPages={totalPages}
          onPrevPage={goToPreviousPage}
          onNextPage={goToNextPage}
          onGoToPage={goToPage}
        />
      </div>

      {/* Backlinks Slide Panel */}
      <BacklinksSlidePanel
        isOpen={isBacklinksPanelOpen}
        docked={canDockLinks}
        onClose={() => setIsBacklinksPanelOpen(false)}
        documentId={documentId}
        onNoteSelect={(noteId, title) => {
          window.dispatchEvent(new CustomEvent('open-note-split-view', {
            detail: { noteId, title }
          }));
        }}
        onDocumentSelect={(docId, title) => {
          window.dispatchEvent(new CustomEvent('open-document-split-view', {
            detail: { documentId: docId, title }
          }));
        }}
      />
      {pendingQuote && (
        <QuoteTargetDialog
          anchor={pendingQuote.anchor}
          from={pendingQuote.from}
          sessionId={currentSession?.id}
          defaultTitle={document?.title.replace(/\.pdf$/i, '') ?? 'Quotes'}
          onPick={(note) => sendQuote({ id: note.id })}
          onCreate={(newTitle) => sendQuote({ newTitle })}
          onClose={cancelQuote}
        />
      )}
    </div>
  );
};

export default PDFViewer;
