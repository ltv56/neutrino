import React, { useContext, useId, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { flushSync } from 'react-dom';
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
import { ZOOM_STEP, MIN_ZOOM, MAX_ZOOM, PDF_TOOLBAR_HEIGHT } from '@/constants/pdfZoom';
import { COMMENT_COLUMN_WIDTH, COMMENT_COLUMN_MIN_CONTAINER } from '@/constants/comments';
import { columnWidth, isPageCentred } from '@/lib/commentLayout';
import CitedHere, { type LitPaper } from './CitedHere';
import { CitedPaperDock } from './CitedPaper';
import CommentColumn from './CommentColumn';
import CommentDock from './CommentDock';
import { countComments, hasComment, isFigure } from '@/lib/comments';
import { figuresGoToNote } from '@/lib/figureCapture';
import { anchorRects, scaleRects, type Rect } from '@/lib/highlightGeometry';
import BacklinksSlidePanel from '@/components/links/BacklinksSlidePanel';
import { useExitFade, type ExitOptions } from '@/lib/useExitFade';
import SelectionToolbar from './SelectionToolbar';
import AreaSelectLayer from './AreaSelectLayer';
import AreaActions from './AreaActions';
import PageSkeleton from './PageSkeleton';
import FindBar from '@/components/common/FindBar';
import FindMarks, { type DrawnText } from './FindMarks';
import LinkLayer from './LinkLayer';
import { openInBrowser } from './openInBrowser';
import OutlineMenu from './OutlineMenu';
import { useSplitRefit } from '@/hooks/useSplitRefit';
import { usePdfKeyboardShortcuts } from '@/hooks/usePdfKeyboardShortcuts';
import { usePdfWheelZoom } from '@/hooks/usePdfWheelZoom';
import { usePdfReadingProgress } from '@/hooks/usePdfReadingProgress';
import { usePdfJumpEvents } from '@/hooks/usePdfJumpEvents';
import { useCitationPreferences } from '@/hooks/useCitationPreferences';
import { usePaperCitations } from '@/hooks/usePaperCitations';
import { usePdfFind, type PdfFind } from '@/hooks/usePdfFind';
import { usePdfOutline } from '@/hooks/usePdfOutline';
import { chooseStartPage, type OpenAt } from '@/lib/pdfStartPage';
import { formatFigureBlock, formatQuoteBlock } from '@/lib/quoteToNote';
import { setVisiblePage } from '@/lib/visiblePages';
import { navHistory } from '@/lib/navHistory';
import { mountView, takeWaitingView, type PdfView } from '@/lib/pdfViews';
import { OVERLAYS } from '@/lib/pdfShortcuts';
import { placeOnPage, resolveDestination, type LinkTarget, type PageSpot, type PdfLink } from '@/lib/pdfLinks';
import type { PageCitation } from '@/lib/citations/citedAt';
import { nextPlace, type CitedPaper } from '@/lib/citations/citedHere';
import type { VisiblePart } from '@/lib/pdfOutline';
import { PaneContext } from '@/contexts/PaneContext';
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

const COMMENTS_OPEN_KEY = 'neutrino.commentsOpen';
// The column is a flex child that takes the page's room, so its clone is pinned in place while it fades.
const COLUMN_EXIT: ExitOptions = { overlay: true };
// Picking a comment in the dock zooms in to this scale (unless already past it) and puts the highlight in the middle.
const FOCUS_ZOOM = 1.5;
// The Links panel floats over the viewer and is as wide as a comment, so at most it covers the comments.
const LINKS_PANEL_MAX_WIDTH = 320;
// With less than this left for the page the panel lies over it instead
const PAGE_MIN_WIDTH = 360;
// A link lands this far down the viewer, so what comes before it is seen too
const LINK_TOP = 0.25;
const LINK_MARK_HEIGHT = 14;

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

/** A citation whose paper is shown beside the page. */
interface ClickedCitation {
  page: number;
  cited: PageCitation[];
  link: PdfLink;
  marks: PdfLink['rect'][];
  /** Its place at scale 1. */
  rect: Rect;
}

interface PDFViewerProps {
  documentId: string;
  tabId: string; // Tab ID for position tracking
  openAt?: OpenAt; // Optional - the page a link asked for
  initialScrollPosition?: number; // Optional - scroll position to restore
  isFocused?: boolean; // Only the focused split pane handles keyboard navigation
}

const findStatus = ({ query, total, position, isScanning, hasText }: PdfFind): string => {
  if (!hasText) return 'No text in this PDF';
  if (query.trim() === '') return '';
  if (total > 0) return `${position || '–'} / ${total}`;
  return isScanning ? '' : 'No results';
};

const nameOf = (h: Highlight): 'quote' | 'figure' => (isFigure(h) ? 'figure' : 'quote');

const toast = (type: 'error', message: string): void => {
  window.dispatchEvent(new CustomEvent('app:toast', { detail: { type, message } }));
};

const PDFViewer: React.FC<PDFViewerProps> = ({ documentId, tabId, openAt, initialScrollPosition, isFocused = true }) => {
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
  // Each request bumps a counter instead of raising a flag: a flag raised while the page could not be drawn yet
  // stayed true, and every later request (a resize, say) was then ignored.
  const [renderRequest, setRenderRequest] = useState(0);
  const requestRender = useCallback(() => setRenderRequest((n) => n + 1), []);
  const renderServedRef = useRef(0);
  // the zoom to go back to once the comment picked in the dock is let go, and the highlight to bring into view after the zoom renders
  const focusRestoreRef = useRef<{ mode: 'fit-page' | 'fit-width' | 'manual'; manual: number; id: string } | null>(null);
  // where a highlight sat on screen before a focus zoom: the page grows or shrinks from that spot once the new scale has rendered
  // ux/uy: the spot in page units. mode: 'keep' holds it where it was on screen, 'centre' brings it to the middle of the viewer, 'none' only animates.
  const zoomAnchorRef = useRef<{ ux: number; uy: number; x: number; y: number; scale: number; mode: 'keep' | 'centre' | 'none'; at: number } | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const drawnPageRef = useRef<pdfjsLib.PDFPageProxy | null>(null);
  const scaleForRef = useRef<(page: pdfjsLib.PDFPageProxy) => number>(() => 1);
  const pane = useContext(PaneContext);
  // the view Back or Forward asked for, or the place a link leads to: scrolled to once its page is drawn
  const restoringRef = useRef<PdfView | PageSpot | null>(null);
  const linkClickRef = useRef(0);
  const [linkTarget, setLinkTarget] = useState<(PageSpot & { click: number }) | null>(null);
  const [canvasDimensions, setCanvasDimensions] = useState({ width: 0, height: 0 });
  const [currentScale, setCurrentScale] = useState(1.0); // Track current viewport scale
  const [isBacklinksPanelOpen, setIsBacklinksPanelOpen] = useState(false);
  const columnExitRef = useExitFade<HTMLDivElement>(undefined, COLUMN_EXIT);
  const overlayExitRef = useExitFade<HTMLDivElement>();
  const [isTextLayerReady, setIsTextLayerReady] = useState(false);
  const [drawnText, setDrawnText] = useState<DrawnText | null>(null);
  const { showAt, isUnderlined } = useCitationPreferences();
  const [clickedCitation, setClickedCitation] = useState<ClickedCitation | null>(null);
  const citedBeside = showAt === 'side' ? clickedCitation : null;
  const [lit, setLit] = useState<LitPaper | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(() => {
    try {
      return window.localStorage.getItem(COMMENTS_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [containerWidth, setContainerWidth] = useState(0);
  // with the Links panel, which takes its room from the container when docked
  const [paneWidth, setPaneWidth] = useState(0);
  const paneRef = useRef<HTMLDivElement>(null);
  // a narrow pane gives the Links panel its own room, as it would hide a third of the page
  const isLinksDocked = paneWidth < COMMENT_COLUMN_MIN_CONTAINER && paneWidth - COMMENT_COLUMN_WIDTH >= PAGE_MIN_WIDTH;
  const isLinksOver = isBacklinksPanelOpen && !isLinksDocked;
  const [containerHeight, setContainerHeight] = useState(0);
  const linkCount = useLinkCount(documentId, 'document');

  const viewerId = useId();
  useEffect(() => {
    if (loading || !documentId) return;
    setVisiblePage(viewerId, { documentId, page: currentPage });
  }, [viewerId, documentId, currentPage, loading]);
  useEffect(() => () => setVisiblePage(viewerId, null), [viewerId]);

  const { follow: followSplit, release: releaseSplit } = useSplitRefit({
    containerRef,
    canvasRef,
    pageRef,
    targetSize: () => {
      const page = drawnPageRef.current;
      if (!page) return undefined;
      const { width, height } = page.getViewport({ scale: scaleForRef.current(page) });
      return { width, height };
    },
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const sync = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setContainerWidth(w);
      setPaneWidth(paneRef.current?.clientWidth ?? 0);
      setContainerHeight(h);
      const prev = lastContainerSizeRef.current;
      const changed = prev.width !== 0 && (prev.width !== w || prev.height !== h);
      lastContainerSizeRef.current = { width: w, height: h };
      if (changed && zoomMode !== 'manual') {
        const sliding = followSplit(prev);
        if (sliding) void sliding.then(requestRender, requestRender);
        else requestRender();
      }
    };
    const observer = new ResizeObserver(() => {
      // the split changes the width before this paints: waiting a frame would show the page jump
      if (window.document.querySelector('.split-pane-enter')?.getAnimations().length) return sync();
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(sync);
    });
    observer.observe(el);
    sync();
    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [loading, zoomMode, requestRender, followSplit]);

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
    createFromArea,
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

  const [isPickingArea, setIsPickingArea] = useState(false);
  // drawn, and waiting for the reader to say where it goes
  const [pickedArea, setPickedArea] = useState<Rect | null>(null);
  const cancelArea = useCallback((): void => {
    setIsPickingArea(false);
    setPickedArea(null);
  }, []);
  useEffect(() => cancelArea, [documentId, currentPage, cancelArea]);

  // Reset textLayer ready flag when page changes
  useEffect(() => {
    setIsTextLayerReady(false);
  }, [currentPage]);

  const hasPageComments = highlights.some((h) => h.id === editingId || hasComment(h));

  const persistCommentsOpen = useCallback(
    (next: boolean, remember = true) => {
      setCommentsOpen(next);
      requestRender();
      if (!remember) return;
      try {
        window.localStorage.setItem(COMMENTS_OPEN_KEY, String(next));
      } catch {
        // storage is only a convenience
      }
    },
    [requestRender]
  );

  // Where the comments go, decided by the pane's width and zoom, never by the dock itself: the dock shrinks a fitted page,
  // so a test on the page size would flip with every change of the dock.
  // - wide pane: the column beside the page; the fit modes make room for it, a fixed zoom needs the page to leave room
  // - otherwise: the dock under the page
  // +1: a page fitted next to the column can come out a fraction of a pixel too wide
  // before the first measure the width is 0, which would read as a narrow pane and send the comments to the dock
  const measured = containerWidth > 0;
  const columnRoom = containerWidth + 1 >= canvasDimensions.width + 64 + COMMENT_COLUMN_WIDTH;
  const columnCapable = containerWidth >= COMMENT_COLUMN_MIN_CONTAINER && (zoomMode !== 'manual' || columnRoom);
  const commentsWantColumn = commentsOpen && hasPageComments;
  const wantsColumn = (commentsWantColumn || citedBeside !== null) && measured && columnCapable;
  // a fitted page is still shrinking to the column for a moment: nothing shows yet, rather than a dock that flashes
  const showColumn = wantsColumn && columnRoom;
  const isCentred = isPageCentred(containerWidth, canvasDimensions.width);
  const cardsWidth = columnWidth(containerWidth, canvasDimensions.width);
  // the dock stays on a page without comments too, at the same height, so turning the page does not move the PDF
  const showDock = commentsOpen && measured && !columnCapable;

  // Comments opened in the dock do not jump into the column when the pane or zoom gives it room: they close.
  // Ones that a zoom or a narrower pane took out of the column go back to it.
  const lastPlacementRef = useRef<{ at: 'column' | 'dock'; wasColumn: boolean } | null>(null);
  const placement = wantsColumn && commentsWantColumn ? 'column' : showDock ? 'dock' : null;
  useEffect(() => {
    if (!placement) {
      lastPlacementRef.current = null;
      return;
    }
    const last = lastPlacementRef.current;
    if (last?.at === 'dock' && placement === 'column' && !last.wasColumn) persistCommentsOpen(false, false);
    lastPlacementRef.current = { at: placement, wasColumn: placement === 'column' || (last?.wasColumn ?? false) };
  }, [placement, persistCommentsOpen]);

  // PDF Cache
  const { getDocument: getCachedDocument, addDocument: cacheDocument } = usePDFCache();

  // Figma-style: full height, the nav bar overlays. Reads the container as it is now.
  scaleForRef.current = (page) => {
    const container = containerRef.current;
    if (!container || zoomMode === 'manual') return manualZoom;
    const base = page.getViewport({ scale: 1.0 });
    const verticalPadding = 32;
    // Wide viewers keep room for the comment column only when the page has comments to show.
    const reserveColumn = (commentsWantColumn || citedBeside !== null) && container.clientWidth >= COMMENT_COLUMN_MIN_CONTAINER;
    const toWidth = (container.clientWidth - 64 - (reserveColumn ? COMMENT_COLUMN_WIDTH : 0)) / base.width;
    if (zoomMode === 'fit-width') return toWidth;
    return Math.min((container.clientHeight - verticalPadding) / base.height, toWidth);
  };

  const renderPage = useCallback(async (pdf: pdfjsLib.PDFDocumentProxy, pageNumber: number) => {
    const gen = ++renderGenRef.current;

    // Cancel previous render if still running
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    const page = await pdf.getPage(pageNumber);

    const canvas = canvasRef.current;
    const container = containerRef.current;
    const textLayer = textLayerRef.current;
    if (!canvas || !container || gen !== renderGenRef.current) return;

    const context = canvas.getContext('2d');
    if (!context) return;
    const finalScale = scaleForRef.current(page);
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
      drawnPageRef.current = page;
      releaseSplit(); // same task as the swap, so the shrunk picture never shows on the new size
      // Store CSS canvas dimensions and current scale for highlight overlay
      // committed now, in the same task as the canvas swap: the zoom animation must be set before the new size is ever painted
      flushSync(() => {
        setCanvasDimensions({ width: viewport.width, height: viewport.height });
        setCurrentScale(finalScale);
        // a zoom keeps the marks; another page must not show the old ones
        setDrawnText((prev) => (prev?.page === pageNumber ? prev : null));
      });
      const restoring = restoringRef.current;
      restoringRef.current = null;
      if (restoring?.page === pageNumber) {
        const box = container.getBoundingClientRect();
        const drawn = canvas.getBoundingClientRect();
        const x = drawn.left + restoring.x * finalScale - box.left;
        const y = drawn.top + restoring.y * finalScale - box.top;
        if ('zoomMode' in restoring) {
          container.scrollTop += y - container.clientHeight / 2;
          container.scrollLeft += x - container.clientWidth / 2;
        } else {
          container.scrollTop += y - container.clientHeight * LINK_TOP;
          if (x < 0 || x > container.clientWidth * (1 - LINK_TOP)) container.scrollLeft += x - container.clientWidth * LINK_TOP;
          setLinkTarget({ ...restoring, click: linkClickRef.current });
        }
      }

      // Render text layer using PDF.js built-in TextLayer class
      if (textLayer) {
        try {
          // Clear previous content and set dimensions to match viewport
          textLayer.innerHTML = '';
          textLayer.style.width = `${viewport.width}px`;
          textLayer.style.height = `${viewport.height}px`;
          textLayer.style.setProperty('--scale-factor', viewport.scale.toString());

          const textContent = await page.getTextContent();
          // a newer render owns the layer now: adding to it would double the text
          if (gen !== renderGenRef.current) return;
          setDrawnText({ page: pageNumber, source: page, content: textContent, viewport });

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
          if (gen !== renderGenRef.current) return;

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
  }, [releaseSplit]);

  // The backend knows which port it bound; probing could reach another running instance
  const getServerPort = useCallback(async (): Promise<number | null> => {
    try {
      return await pdfService.getServerPort();
    } catch (err) {
      console.error('[PDF] PDF server is not running:', err);
      return null;
    }
  }, []);

  const showView = useCallback((view: PdfView): void => {
    focusRestoreRef.current = null;
    zoomAnchorRef.current = null;
    restoringRef.current = view;
    setZoomMode(view.zoomMode);
    setManualZoom(view.manualZoom);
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
        const waiting = takeWaitingView(pane, tabId);
        if (waiting) showView(waiting);
        const startPage = waiting?.page ?? chooseStartPage({ openAt, readingProgress: doc.reading_progress, numPages: pdf.numPages });
        setCurrentPage(startPage);
        setLoading(false);
        requestRender();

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

      // 5. Cache it, then store PDF and prepare to render
      finishLoad(cacheDocument(documentId, pdf));
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      console.error('Failed to load PDF:', err);
      setError(err instanceof Error ? err.message : 'Failed to load PDF');
      setLoading(false);
    }
  }, [documentId, getCachedDocument, cacheDocument, getServerPort, tabId, pane, showView, openAt, requestRender]);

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
    if (renderRequest === renderServedRef.current || !pdfDocRef.current || !canvasRef.current) return;
    renderServedRef.current = renderRequest;
    renderPage(pdfDocRef.current, currentPage);
  }, [renderRequest, currentPage, renderPage]);

  // Page navigation handlers
  const goToPage = useCallback((pageNum: number) => {
    if (pageNum >= 1 && pageNum <= totalPages && pdfDocRef.current) {
      linkClickRef.current += 1; // a link still looking for its page came first, so it gives way
      setCurrentPage(pageNum);
      requestRender();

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
  }, [totalPages, tabId, document, requestRender]);

  // A link, a search hit or a typed page number: Back returns from it
  const jumpToPage = useCallback((pageNum: number) => {
    if (pageNum !== currentPage && pageNum >= 1 && pageNum <= totalPages) navHistory.jump(pane);
    goToPage(pageNum);
  }, [currentPage, totalPages, goToPage, pane]);

  const openLink = useCallback(async (link: LinkTarget): Promise<void> => {
    if ('url' in link) {
      await openInBrowser(link.url);
      return;
    }
    const pdf = pdfDocRef.current;
    if (!pdf) return;
    const load = loadGenRef.current;
    const click = ++linkClickRef.current;
    const spot = await resolveDestination(pdf, link.dest);
    const page = spot && (await pdf.getPage(spot.page).catch(() => null));
    if (load !== loadGenRef.current || click !== linkClickRef.current) return;
    if (!page) {
      toast('error', 'This link leads nowhere in this PDF');
      return;
    }
    navHistory.jump(pane); // also within one page: the place left can be far up
    zoomAnchorRef.current = null;
    restoringRef.current = placeOnPage(page.getViewport({ scale: 1 }), spot);
    goToPage(spot.page);
  }, [goToPage, pane]);

  const captureView = (): PdfView | undefined => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (loading || error || !canvas || !container || canvasDimensions.width === 0) return undefined;
    const box = container.getBoundingClientRect();
    const drawn = canvas.getBoundingClientRect();
    return {
      page: currentPage,
      zoomMode,
      manualZoom,
      x: (box.left + container.clientWidth / 2 - drawn.left) / currentScale,
      y: (box.top + container.clientHeight / 2 - drawn.top) / currentScale,
    };
  };
  const restoreView = (view: PdfView): boolean => {
    if (loading || error) return false;
    showView(view);
    goToPage(view.page);
    return true;
  };
  const viewHandleRef = useRef({ capture: captureView, restore: restoreView });
  useLayoutEffect(() => {
    viewHandleRef.current = { capture: captureView, restore: restoreView };
  });
  // a layout effect: its cleanup runs while the page is still in the document, so the scroll can be read
  useLayoutEffect(
    () =>
      mountView(pane, tabId, {
        capture: () => viewHandleRef.current.capture(),
        restore: (view) => viewHandleRef.current.restore(view),
      }),
    [pane, tabId]
  );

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

  // The page point at the middle of the viewer stays put while the zoom changes.
  const captureViewAnchor = useCallback((): void => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const box = container.getBoundingClientRect();
    const page = canvas.getBoundingClientRect();
    const x = box.left + container.clientWidth / 2;
    const y = box.top + container.clientHeight / 2;
    zoomAnchorRef.current = {
      ux: (x - page.left) / currentScale,
      uy: (y - page.top) / currentScale,
      x,
      y,
      scale: currentScale,
      mode: 'keep',
      at: performance.now(),
    };
  }, [currentScale]);

  const zoomIn = useCallback(() => {
    focusRestoreRef.current = null;
    captureViewAnchor();
    const base = zoomMode === 'manual' ? manualZoom : currentScale;
    setZoomMode('manual');
    setManualZoom(Math.min(Math.round((base + ZOOM_STEP) * 100) / 100, MAX_ZOOM));
    requestRender();
  }, [zoomMode, manualZoom, currentScale, requestRender, captureViewAnchor]);

  const zoomOut = useCallback(() => {
    focusRestoreRef.current = null;
    captureViewAnchor();
    const base = zoomMode === 'manual' ? manualZoom : currentScale;
    setZoomMode('manual');
    setManualZoom(Math.max(Math.round((base - ZOOM_STEP) * 100) / 100, MIN_ZOOM));
    requestRender();
  }, [zoomMode, manualZoom, currentScale, requestRender, captureViewAnchor]);

  const fitToPage = useCallback(() => {
    focusRestoreRef.current = null;
    captureViewAnchor();
    setZoomMode('fit-page');
    requestRender();
  }, [requestRender, captureViewAnchor]);

  const fitToWidth = useCallback(() => {
    focusRestoreRef.current = null;
    captureViewAnchor();
    setZoomMode('fit-width');
    requestRender();
  }, [requestRender, captureViewAnchor]);

  const setZoomLevel = useCallback((level: number) => {
    focusRestoreRef.current = null;
    captureViewAnchor();
    setZoomMode('manual');
    setManualZoom(level);
    requestRender();
  }, [requestRender, captureViewAnchor]);

  // Scrolls the page so the highlight sits in the middle of the viewer. Waits a frame: opening a dock row resizes the dock.
  const revealHighlight = useCallback(
    (id: string) => {
      const h = highlights.find((x) => x.id === id);
      const rect = h && scaleRects(anchorRects(h.position_data), currentScale)[0];
      requestAnimationFrame(() => {
        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!rect || !container || !canvas) return;
        const box = container.getBoundingClientRect();
        const page = canvas.getBoundingClientRect();
        container.scrollTo({
          top: container.scrollTop + page.top - box.top + rect.y + rect.height / 2 - container.clientHeight / 2,
          left: container.scrollLeft + page.left - box.left + rect.x + rect.width / 2 - container.clientWidth / 2,
          behavior: 'smooth',
        });
      });
    },
    [highlights, currentScale]
  );

  const captureZoomAnchor = useCallback((id: string, mode: 'centre' | 'none'): void => {
    const h = highlights.find((x) => x.id === id);
    const rect = h && anchorRects(h.position_data)[0];
    const canvas = canvasRef.current;
    if (!rect || !canvas) return;
    const box = canvas.getBoundingClientRect();
    const ux = rect.x + rect.width / 2;
    const uy = rect.y + rect.height / 2;
    zoomAnchorRef.current = {
      ux,
      uy,
      x: box.left + ux * currentScale,
      y: box.top + uy * currentScale,
      scale: currentScale,
      mode,
      at: performance.now(),
    };
  }, [highlights, currentScale]);

  // The page point under the wheel, held for as long as the pointer stays still
  const wheelPointRef = useRef({ ux: 0, uy: 0 });
  usePdfWheelZoom({
    containerRef,
    isReady: !loading && !error,
    getScale: () =>
      canvasDimensions.width > 0 && drawnPageRef.current?.pageNumber === currentPage ? currentScale : undefined,
    // Stretches the picture already drawn: drawing at every notch would fall behind the wheel
    zoomTo: (scale, { x, y }, isNewPoint) => {
      const page = drawnPageRef.current;
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!page || !canvas || !container) return;
      focusRestoreRef.current = null;
      zoomAnchorRef.current = null;
      restoringRef.current = null;
      // a page drawn at the old scale must not land on this one, and a moving page cannot be measured
      renderGenRef.current += 1;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      pageRef.current?.getAnimations().forEach((animation) => animation.cancel());

      if (isNewPoint) {
        const before = canvas.getBoundingClientRect();
        wheelPointRef.current = { ux: (x - before.left) / currentScale, uy: (y - before.top) / currentScale };
      }
      const { width, height } = page.getViewport({ scale });
      for (const layer of [canvas, textLayerRef.current]) {
        if (!layer) continue;
        layer.style.width = `${width}px`;
        layer.style.height = `${height}px`;
      }
      textLayerRef.current?.style.setProperty('--scale-factor', scale.toString());
      flushSync(() => {
        clearTextSelection();
        setZoomMode('manual');
        setManualZoom(scale);
        setCanvasDimensions({ width, height });
        setCurrentScale(scale);
      });
      const after = canvas.getBoundingClientRect();
      container.scrollTop += after.top + wheelPointRef.current.uy * scale - y;
      container.scrollLeft += after.left + wheelPointRef.current.ux * scale - x;
    },
    settle: requestRender,
  });

  // The new scale is on screen: place the spot (kept where it was, or in the middle), then let the page grow or shrink from there.
  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const wrap = pageRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!anchor || !wrap || !canvas || !container || Math.abs(currentScale - anchor.scale) < 0.001) return;
    zoomAnchorRef.current = null;
    if (performance.now() - anchor.at > 2000) return;
    const cx = anchor.ux * currentScale;
    const cy = anchor.uy * currentScale;
    let page = canvas.getBoundingClientRect();
    if (anchor.mode !== 'none') {
      const box = container.getBoundingClientRect();
      const targetX = anchor.mode === 'centre' ? box.left + container.clientWidth / 2 : anchor.x;
      const targetY = anchor.mode === 'centre' ? box.top + container.clientHeight / 2 : anchor.y;
      container.scrollTop += page.top + cy - targetY;
      container.scrollLeft += page.left + cx - targetX;
      page = canvas.getBoundingClientRect();
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const wrapBox = wrap.getBoundingClientRect();
    wrap.style.transformOrigin = `${page.left - wrapBox.left + cx}px ${page.top - wrapBox.top + cy}px`;
    // The scale moves in log steps so the zoom speed feels even: a straight scale ramp rushes the first moments of a 4x jump.
    const ratio = anchor.scale / currentScale;
    const dx = anchor.x - (page.left + cx);
    const dy = anchor.y - (page.top + cy);
    const steps = 20;
    const frames = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const left = Math.pow(1 - t, 3);
      return { offset: t, transform: `translate(${dx * left}px, ${dy * left}px) scale(${Math.exp(Math.log(ratio) * left)})` };
    });
    const anim = wrap.animate(frames, {
      duration: 280 + 130 * Math.min(Math.abs(Math.log(ratio)), 1.4),
      easing: 'linear',
    });
    anim.onfinish = anim.oncancel = () => {
      wrap.style.transformOrigin = '';
    };
  }, [currentScale]);

  // the comment was let go (Esc, a click elsewhere, the same row again): back to the zoom it came from
  useEffect(() => {
    const prev = focusRestoreRef.current;
    if (!prev || activeId || editingId) return;
    focusRestoreRef.current = null;
    captureZoomAnchor(prev.id, 'none');
    setZoomMode(prev.mode);
    setManualZoom(prev.manual);
    requestRender();
  }, [activeId, editingId, requestRender, captureZoomAnchor]);

  const getPdf = useCallback(() => pdfDocRef.current, []);
  const { onPage: citations, papers: citedPapers } = usePaperCitations(documentId, getPdf, drawnText?.page ?? 0, drawnText !== null);
  const openFromPage = (link: PdfLink, cited: PageCitation[]): void => {
    if (showAt !== 'side' || cited.length === 0 || !drawnText) {
      void openLink(link);
      return;
    }
    const [x1, y1, x2, y2] = drawnText.source.getViewport({ scale: 1 }).convertToViewportRectangle([...link.rect]) as number[];
    setClickedCitation({
      page: drawnText.page,
      cited,
      link,
      marks: cited.length === 1 ? cited[0].boxes : [link.rect],
      rect: { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) },
    });
  };
  const litPaper = lit && citedPapers.find(({ paper }) => paper.id === lit.id);
  const showCitedPlace = (cited: CitedPaper): void => {
    const place = nextPlace(cited.places, lit?.id === cited.paper.id ? lit.place : null, currentPage);
    const { page, boxes } = cited.places[place];
    setLit({ id: cited.paper.id, place });
    void openLink({ dest: [page - 1, { name: 'XYZ' }, boxes[0][0], boxes[0][3]] });
  };
  useEffect(() => setLit(null), [documentId, isBacklinksPanelOpen]);
  const isCitedBeside = citedBeside !== null;
  // a fitted page makes room for the column, and takes it back
  useEffect(() => requestRender(), [isCitedBeside, requestRender]);
  useEffect(() => {
    const clear = (): void => setClickedCitation(null);
    clear();
    // the card would offer to open a paper that is gone
    window.addEventListener('document-deleted', clear);
    return () => window.removeEventListener('document-deleted', clear);
  }, [documentId, showAt]);
  const outline = usePdfOutline(getPdf, canvasDimensions.width > 0);
  const getVisiblePart = (): VisiblePart | undefined => {
    const page = drawnPageRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!page || !canvas || !container) return undefined;
    const above = container.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
    const viewport = page.getViewport({ scale: currentScale });
    const heightAt = (y: number): number => viewport.convertToPdfPoint(0, y)[1] as number;
    return { page: page.pageNumber, top: heightAt(above), bottom: heightAt(above + container.clientHeight) };
  };
  const find = usePdfFind({ getPdf, currentPage, goToPage: (page, leaving) => (leaving ? jumpToPage(page) : goToPage(page)) });

  // an open comment closes before the find bar, but only one that is on screen to be closed
  const commentTakesEsc =
    !editingId && highlights.some((h) => h.id === activeId) && (showColumn || showDock || !isLinksOver);

  usePdfKeyboardShortcuts({
    isFocused,
    containerRef,
    goToPreviousPage,
    goToNextPage,
    zoomIn,
    zoomOut,
    fitToPage,
    openFind: find.open,
    closeFind: find.isOpen && !commentTakesEsc && !isPickingArea && !pickedArea ? find.close : undefined,
  });
  // page 1 before the document has loaded is not a position: saving it would wipe the real one
  usePdfReadingProgress(!loading && !error && document?.id === documentId ? documentId : undefined, currentPage);
  usePdfJumpEvents(documentId, jumpToPage, pulseHighlight);

  const [pendingQuote, setPendingQuote] = useState<Quote | null>(null);
  const { currentSession } = useSessionsContext();
  const { success: showSuccess } = useToast();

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
        const failed = (): void => toast('error', `Could not undo: the ${nameOf(highlight)} in ${title} was changed`);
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
        toast('error', `Could not save to the note, ${nameOf(highlight)} copied instead`);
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

  const addFigure = async (area: Rect, choose: boolean): Promise<void> => {
    const docTitle = document?.title;
    const page = canvasRef.current?.getBoundingClientRect();
    if (!docTitle || !page) return;
    const anchor = { x: page.left + area.x * currentScale, y: page.top + (area.y + area.height) * currentScale };
    const note = choose ? undefined : currentTarget();

    const created = await createFromArea(area);
    if (!created) return;
    const quote = { markdown: formatFigureBlock(docTitle, created.page_number, created.id), highlight: created, anchor };
    if (note) void addQuote(quote, { id: note.id });
    else setPendingQuote(quote);
  };

  const pickArea = (area: Rect): void => {
    setIsPickingArea(false);
    if (figuresGoToNote()) void addFigure(area, false);
    else setPickedArea(area);
  };

  // Restore scroll position on mount
  useEffect(() => {
    if (!initialScrollPosition || !containerRef.current) return;

    const scrollHeight = containerRef.current.scrollHeight;
    const scrollTop = initialScrollPosition * scrollHeight;
    containerRef.current.scrollTop = scrollTop;
  }, [initialScrollPosition]);

  // A card shows on its own when it is the active (or edited) one, even with the column closed
  const activeCardVisible = highlights.some(
    (h) => h.id === editingId || (h.id === activeId && hasComment(h))
  );

  // Esc lets go of the marked citations, then of the cited paper, once nothing in front of them takes the key
  const isLit = lit !== null;
  const citedTakesEsc = (isCitedBeside || isLit) && isFocused && !activeCardVisible && !find.isOpen && !isPickingArea && !pickedArea;
  useEffect(() => {
    if (!citedTakesEsc) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || window.document.querySelector(OVERLAYS)) return;
      e.preventDefault();
      if (isLit) setLit(null);
      else setClickedCitation(null);
    };
    window.document.addEventListener('keydown', onKey);
    return () => window.document.removeEventListener('keydown', onKey);
  }, [citedTakesEsc, isLit]);

  if (loading) {
    return (
      <div className="relative h-full">
        <PageSkeleton />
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

  // the comment being read or written comes first, then the cited paper
  const showCitedDock = citedBeside !== null && measured && !columnCapable && !activeCardVisible;
  const commentsVisible = (showColumn && commentsWantColumn) || (showDock && !showCitedDock) || activeCardVisible;

  // A row of the dock was picked. The page zooms to the highlight, and the same comment picked again lets it go.
  const focusHighlight = (id: string) => {
    if (id === activeId && id !== editingId) {
      activateFromCard(null);
      return;
    }
    activateFromCard(id);
    if (currentScale + 0.01 < FOCUS_ZOOM) {
      focusRestoreRef.current ??= { mode: zoomMode, manual: manualZoom, id };
      focusRestoreRef.current.id = id;
      captureZoomAnchor(id, 'centre');
      setZoomMode('manual');
      setManualZoom(FOCUS_ZOOM);
      requestRender();
    } else {
      if (focusRestoreRef.current) focusRestoreRef.current.id = id;
      revealHighlight(id);
    }
  };

  const toggleComments = () => {
    if (editingId) return;
    if (commentsVisible) {
      persistCommentsOpen(false);
      activateFromCard(null);
    } else {
      if (showCitedDock) setClickedCitation(null);
      persistCommentsOpen(true);
    }
  };

  const citedCard = citedBeside && {
    cited: citedBeside.cited,
    rect: citedBeside.page === currentPage ? citedBeside.rect : null,
    onShowReference: () => void openLink(citedBeside.link),
    onClose: () => setClickedCitation(null),
  };

  const commentColumn = (mode: 'column' | 'overlay') => (
    <CommentColumn
      // a column open only for a cited paper does not bring the closed comments back
      highlights={mode === 'overlay' || commentsWantColumn ? highlights : highlights.filter((h) => h.id === activeId || h.id === editingId)}
      beside={mode === 'column' ? citedCard : null}
      currentScale={currentScale}
      mode={mode}
      pageWidth={canvasDimensions.width}
      pageHeight={canvasDimensions.height}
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
    <div ref={paneRef} className="relative flex h-full overflow-hidden">
      <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden">
        {/* Scrollable canvas area */}
        {/* stable gutter: a scrollbar showing up must not shrink the width the column check uses */}
        <div ref={containerRef} className="flex-1 min-h-0 overflow-auto p-4" style={{ scrollbarGutter: 'stable' }}>
          <div className="min-h-full flex items-center">
            <div className="flex items-start" style={{ margin: '0 auto' }}>
              <div
                ref={pageRef}
                style={{
                  position: 'relative',
                  flexShrink: 0,
                  padding: '0 16px',
                }}
              >
                <canvas
                  ref={canvasRef}
                  className="pdf-canvas shadow-lg"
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

                {drawnText && (
                  <LinkLayer
                    key={`links-${drawnText.page}`}
                    page={drawnText.source}
                    viewport={drawnText.viewport}
                    width={canvasDimensions.width}
                    height={canvasDimensions.height}
                    citations={citations}
                    isUnderlined={isUnderlined}
                    hasHoverCard={showAt === 'citation'}
                    marked={citedBeside?.page === drawnText.page ? citedBeside.marks : []}
                    lit={litPaper?.places.filter(({ page }) => page === drawnText.page).flatMap(({ boxes }) => boxes) ?? []}
                    onOpen={openFromPage}
                  />
                )}
                {linkTarget?.mark && linkTarget.page === currentPage && (
                  <div
                    key={`target-${linkTarget.click}`}
                    aria-hidden
                    className="pdf-link-target"
                    onAnimationEnd={() => setLinkTarget(null)}
                    style={{
                      left: 16 + linkTarget.mark.left * currentScale,
                      top: linkTarget.y * currentScale,
                      width: linkTarget.mark.width * currentScale,
                      height: LINK_MARK_HEIGHT * currentScale,
                      zIndex: 3,
                    }}
                  />
                )}

                {find.isOpen && drawnText && (
                  <FindMarks
                    text={drawnText}
                    spans={find.spansOn(drawnText.page)}
                    active={find.active}
                    containerRef={containerRef}
                    width={canvasDimensions.width}
                    height={canvasDimensions.height}
                  />
                )}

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
                <AreaSelectLayer
                  containerRef={containerRef}
                  width={canvasDimensions.width}
                  height={canvasDimensions.height}
                  scale={currentScale}
                  isPicking={isPickingArea}
                  picked={pickedArea}
                  onPick={pickArea}
                  onCancel={cancelArea}
                />
                {pickedArea && (
                  <AreaActions
                    box={scaleRects([pickedArea], currentScale)[0]}
                    pageWidth={canvasDimensions.width}
                    onAddToNote={(choose) => {
                      setPickedArea(null);
                      void addFigure(pickedArea, choose);
                    }}
                    onComment={() => {
                      setPickedArea(null);
                      void createFromArea(pickedArea, 'comment');
                    }}
                    onKeep={() => {
                      setPickedArea(null);
                      void createFromArea(pickedArea);
                    }}
                    onClose={() => setPickedArea(null)}
                  />
                )}
                {/* A floating Links panel sits under the cards (z 1000), so they step aside while it is open */}
                {!showColumn && !showDock && !isLinksOver && (
                  <div
                    ref={overlayExitRef}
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
                {showColumn && isCentred && (
                  <div
                    ref={columnExitRef}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 'calc(100% + 4px)',
                      width: cardsWidth,
                      height: canvasDimensions.height,
                    }}
                  >
                    {commentColumn('column')}
                  </div>
                )}
              </div>
              {showColumn && !isCentred && (
                <div ref={columnExitRef} style={{ position: 'relative', width: COMMENT_COLUMN_WIDTH, height: canvasDimensions.height, flexShrink: 0 }}>
                  <div style={{ position: 'absolute', top: 0, left: 0, width: cardsWidth, height: '100%' }}>{commentColumn('column')}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        {find.isOpen && (
          <FindBar
            label="Find in PDF"
            query={find.query}
            status={findStatus(find)}
            total={find.total}
            focusRequest={find.focusRequest}
            onQuery={find.setQuery}
            onStep={find.step}
            onClose={find.close}
            side={isLinksOver ? 'left' : 'right'}
          />
        )}

        {isPickingArea && (
          <div
            role="status"
            className="motion-fade pointer-events-none absolute left-1/2 top-3 z-[1100] -translate-x-1/2 whitespace-nowrap rounded-md px-2.5 py-1 text-xs"
            style={{ background: 'var(--bg-popup)', border: '1px solid var(--pane-focus)', color: 'var(--fg-primary)' }}
          >
            Drag over a figure or table · Esc to cancel
          </div>
        )}

        {/* until the first page is drawn */}
        {canvasDimensions.width === 0 && <PageSkeleton />}

        {showCitedDock && citedCard && (
          <CitedPaperDock cited={citedCard.cited} onShowReference={citedCard.onShowReference} onClose={citedCard.onClose} />
        )}
        {showDock && !showCitedDock && (
          <CommentDock
            highlights={highlights}
            activeId={activeId}
            editingId={editingId}
            pulse={cardPulse}
            onActivate={activateFromCard}
            onPick={focusHighlight}
            onStartEdit={startEdit}
            onSave={saveNote}
            onCancel={cancelEdit}
            onDraftChange={setEditingDraft}
            onDelete={deleteHighlight}
          />
        )}

        <PDFToolbar
          start={
            outline.entries.length > 0 && (
              <OutlineMenu
                outline={outline}
                getVisible={getVisiblePart}
                onPick={(entry) => void openLink(entry)}
                viewerWidth={containerWidth}
                viewerHeight={containerHeight}
              />
            )
          }
          zoomMode={zoomMode}
          manualZoom={manualZoom}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onFitPage={fitToPage}
          onFitWidth={fitToWidth}
          onSetZoomLevel={setZoomLevel}
          isPickingArea={isPickingArea}
          onTogglePickArea={() => {
            setPickedArea(null);
            setIsPickingArea(!isPickingArea);
          }}
          isBacklinksOpen={isBacklinksPanelOpen}
          linkCount={linkCount + citedPapers.length}
          onToggleBacklinks={() => setIsBacklinksPanelOpen(!isBacklinksPanelOpen)}
          commentsOpen={commentsVisible}
          commentCount={countComments(highlights)}
          onToggleComments={toggleComments}
          currentPage={currentPage}
          totalPages={totalPages}
          onPrevPage={goToPreviousPage}
          onNextPage={goToNextPage}
          onGoToPage={jumpToPage}
        />
      </div>

      {/* Backlinks Slide Panel */}
      <BacklinksSlidePanel
        isOpen={isBacklinksPanelOpen}
        docked={isLinksDocked}
        defaultWidth={COMMENT_COLUMN_WIDTH}
        maxWidth={LINKS_PANEL_MAX_WIDTH}
        bottomInset={PDF_TOOLBAR_HEIGHT}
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
      >
        <CitedHere papers={citedPapers} lit={lit} onPick={showCitedPlace} />
      </BacklinksSlidePanel>
      {pendingQuote && (
        <QuoteTargetDialog
          anchor={pendingQuote.anchor}
          from={pendingQuote.from}
          sessionId={currentSession?.id}
          what={nameOf(pendingQuote.highlight)}
          defaultTitle={document?.title.replace(/\.pdf$/i, '') ?? 'Quotes'}
          onPick={(note) => sendQuote({ id: note.id })}
          onCreate={(newTitle) => sendQuote({ newTitle })}
          onClose={() => setPendingQuote(null)}
        />
      )}
    </div>
  );
};

export default PDFViewer;
