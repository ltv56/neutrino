import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { TextLayer } from 'pdfjs-dist';
import { documentService, documentPositionTracker, pdfService } from '@/services';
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
import SelectionToolbar from './SelectionToolbar';
import { isEditableEventTarget } from '@/lib/pdfShortcuts';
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

interface PDFViewerProps {
  documentId: string;
  tabId: string; // Tab ID for position tracking
  initialPage?: number; // Optional - which page to open (from wiki links)
  initialScrollPosition?: number; // Optional - scroll position to restore
  isFocused?: boolean; // Only the focused split pane handles keyboard navigation
}

const PDFViewer: React.FC<PDFViewerProps> = ({ documentId, tabId, initialPage, initialScrollPosition, isFocused = true }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const renderGenRef = useRef(0);
  const consumedInitialPageRef = useRef<string | null>(null);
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
  const [isTextLayerReady, setIsTextLayerReady] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(() => {
    try {
      return window.localStorage.getItem(COMMENTS_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [containerWidth, setContainerWidth] = useState(0);
  const [canDockLinks, setCanDockLinks] = useState(true);
  const [floatAll, setFloatAll] = useState(false);
  // narrow viewer: the comments button shrinks the page so the column fits beside it
  const [fitColumn, setFitColumn] = useState(false);
  const linkCount = useLinkCount(documentId, 'document');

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
    const sync = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setContainerWidth(w);
      const prev = lastContainerSizeRef.current;
      const changed = prev.width !== 0 && (prev.width !== w || prev.height !== h);
      lastContainerSizeRef.current = { width: w, height: h };
      if (changed && zoomMode !== 'manual') {
        setNeedsRender(true);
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

    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;

    // Store CSS canvas dimensions and current scale for highlight overlay
    setCanvasDimensions({ width: viewport.width, height: viewport.height });
    setCurrentScale(finalScale);

    const renderContext = {
      canvasContext: context,
      viewport: viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
    };

    renderTaskRef.current = page.render(renderContext);

    try {
      await renderTaskRef.current.promise;
      if (gen !== renderGenRef.current) return;
      renderTaskRef.current = null;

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
  const lastSavedProgressRef = useRef<{ documentId: string; page: number } | null>(null);
  const latestProgressRef = useRef<{ documentId: string; page: number } | null>(null);

  const loadDocument = useCallback(async () => {
    if (!documentId) return;
    const gen = ++loadGenRef.current;

    try {
      const startTime = performance.now();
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

      // 2. Check cache
      const cachedPdf = getCachedDocument(documentId);
      if (cachedPdf) {
        pdfDocRef.current = cachedPdf;
        setTotalPages(cachedPdf.numPages);
        // Determine starting page: prioritize initialPage, then reading_progress, then default to 1
        let startPage = 1;
        const initialKey = `${documentId}:${initialPage ?? ''}`;
        if (
          initialPage &&
          initialPage >= 1 &&
          initialPage <= cachedPdf.numPages &&
          consumedInitialPageRef.current !== initialKey
        ) {
          startPage = initialPage;
          consumedInitialPageRef.current = initialKey;
        } else if (doc.reading_progress > 0 && doc.reading_progress <= cachedPdf.numPages) {
          startPage = doc.reading_progress;
        }
        setCurrentPage(startPage);
        setLoading(false);
        setNeedsRender(true);

        // Track initial position
        if (tabId) {
          tabPositionTracker.updatePosition(tabId, {
            currentPage: startPage,
          });
        }

        // Dispatch page change event for initial page
        window.dispatchEvent(new CustomEvent('pdf:page-change', {
          detail: {
            documentId,
            pageNumber: startPage,
            documentTitle: doc.title
          }
        }));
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
      pdfDocRef.current = pdf;
      setTotalPages(pdf.numPages);
      // Determine starting page: prioritize initialPage, then reading_progress, then default to 1
      let startPage = 1;
      const initialKey = `${documentId}:${initialPage ?? ''}`;
      if (
        initialPage &&
        initialPage >= 1 &&
        initialPage <= pdf.numPages &&
        consumedInitialPageRef.current !== initialKey
      ) {
        startPage = initialPage;
        consumedInitialPageRef.current = initialKey;
      } else if (doc.reading_progress > 0 && doc.reading_progress <= pdf.numPages) {
        startPage = doc.reading_progress;
      }
      setCurrentPage(startPage);
      setLoading(false);
      setNeedsRender(true);

      // Track initial position
      if (tabId) {
        tabPositionTracker.updatePosition(tabId, {
          currentPage: startPage,
        });
      }

      // Dispatch page change event for initial page
      window.dispatchEvent(new CustomEvent('pdf:page-change', {
        detail: {
          documentId,
          pageNumber: startPage,
          documentTitle: doc.title
        }
      }));
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      console.error('Failed to load PDF:', err);
      setError(err instanceof Error ? err.message : 'Failed to load PDF');
      setLoading(false);
    }
  }, [documentId, getCachedDocument, cacheDocument, getServerPort, tabId, initialPage]);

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

  // Keyboard shortcuts (only in the focused pane and when focus is not in an input/editor/modal)
  useEffect(() => {
    if (!isFocused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (isEditableEventTarget(target)) return;
      if (window.document.querySelector('[role="dialog"], .command-palette-content, [role="menu"]')) {
        return;
      }
      const container = containerRef.current;
      if (
        target &&
        target !== window.document.body &&
        target !== window.document.documentElement &&
        container &&
        !container.contains(target)
      ) {
        return;
      }

      // Navigation shortcuts
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPreviousPage();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToNextPage();
      }

      // Zoom shortcuts
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomIn();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        zoomOut();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        fitToPage();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocused, goToPreviousPage, goToNextPage, zoomIn, zoomOut, fitToPage]);

  // Save reading progress (debounced 2s, and flushed immediately on unmount/tab switch)
  useEffect(() => {
    if (!documentId || currentPage < 1) return;
    latestProgressRef.current = { documentId, page: currentPage };

    const saveNow = async (docId: string, page: number) => {
      const prev = lastSavedProgressRef.current;
      if (prev && prev.documentId === docId && prev.page === page) return;
      lastSavedProgressRef.current = { documentId: docId, page };
      try {
        await documentService.updateReadingProgress(docId, page);
      } catch (err) {
        console.error('Failed to save reading progress:', err);
      }
    };

    const timer = setTimeout(() => {
      void saveNow(documentId, currentPage);
    }, 2000);

    return () => {
      clearTimeout(timer);
    };
  }, [documentId, currentPage]);

  useEffect(() => {
    return () => {
      const pending = latestProgressRef.current;
      const saved = lastSavedProgressRef.current;
      if (pending && (!saved || saved.documentId !== pending.documentId || saved.page !== pending.page)) {
        lastSavedProgressRef.current = pending;
        void documentService.updateReadingProgress(pending.documentId, pending.page).catch(() => {});
      }
    };
  }, []);

  // Restore scroll position on mount
  useEffect(() => {
    if (!initialScrollPosition || !containerRef.current) return;

    const scrollHeight = containerRef.current.scrollHeight;
    const scrollTop = initialScrollPosition * scrollHeight;
    containerRef.current.scrollTop = scrollTop;
  }, [initialScrollPosition]);

  // Listen for direct page jumps (e.g. [[doc#12]] when this PDF tab is already open)
  useEffect(() => {
    const handleJumpToPage = (e: CustomEvent<{ documentId: string; page: number }>) => {
      if (e.detail.documentId === documentId && e.detail.page >= 1) {
        goToPage(e.detail.page);
      }
    };
    window.addEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
    return () => window.removeEventListener('pdf:jump-to-page', handleJumpToPage as EventListener);
  }, [documentId, goToPage]);

  // Listen for jump-to-highlight events from LinksPanel
  useEffect(() => {
    const handleJumpToHighlight = (e: CustomEvent) => {
      const { documentId: targetDocId, pageNumber, highlightId } = e.detail;

      // Only handle if this is the target document
      if (targetDocId === documentId) {
        goToPage(pageNumber);
      }
    };

    window.addEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);

    return () => {
      window.removeEventListener('jump-to-highlight', handleJumpToHighlight as EventListener);
    };
  }, [documentId, goToPage]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-secondary">Loading PDF...</div>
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
                    onHighlight={() => createFromSelection()}
                    onComment={() => createFromSelection('comment')}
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
                <div style={{ position: 'relative', width: COMMENT_COLUMN_WIDTH, height: canvasDimensions.height, flexShrink: 0 }}>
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
    </div>
  );
};

export default PDFViewer;
