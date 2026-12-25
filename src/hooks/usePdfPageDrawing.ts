import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist';
import type { DrawnText } from '@/components/pdf/FindMarks';
import { useSplitRefit } from './useSplitRefit';

export interface Drawn {
  pageNumber: number;
  scale: number;
  canvas: HTMLCanvasElement;
  container: HTMLDivElement;
}

interface PdfPageDrawingOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  /** The box around the canvas, which moves with it. */
  pageRef: RefObject<HTMLDivElement | null>;
  /** The scale to draw a page at, asked for at the last moment. */
  scaleForRef: RefObject<(page: PDFPageProxy) => number>;
  currentPage: number;
  /** Runs once a page is on screen at its new size and before it is painted. Must be stable. */
  onDrawn: (drawn: Drawn) => void;
}

/** Draws a page of a PDF and the text layer over it. */
export function usePdfPageDrawing({ containerRef, pageRef, scaleForRef, currentPage, onDrawn }: PdfPageDrawingOptions) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderGenRef = useRef(0);
  const drawnPageRef = useRef<PDFPageProxy | null>(null);
  const [canvasDimensions, setCanvasDimensions] = useState({ width: 0, height: 0 });
  const [currentScale, setCurrentScale] = useState(1.0);
  const [isTextLayerReady, setIsTextLayerReady] = useState(false);
  const [drawnText, setDrawnText] = useState<DrawnText | null>(null);

  useEffect(() => {
    setIsTextLayerReady(false);
  }, [currentPage]);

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

  const draw = useCallback(async (pdf: PDFDocumentProxy, pageNumber: number) => {
    const gen = ++renderGenRef.current;

    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;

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
      onDrawn({ pageNumber, scale: finalScale, canvas, container });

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
            console.warn('[PDF] No text content available for this page');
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
        } catch (textLayerError) {
          console.error('[PDF] Text layer rendering error:', textLayerError);
        }
      }
    } catch (err: unknown) {
      // Ignore cancellation errors
      if (err && typeof err === 'object' && 'name' in err && err.name !== 'RenderingCancelledException') {
        console.error('Render error:', err);
      }
    }
  }, [containerRef, scaleForRef, releaseSplit, onDrawn]);

  /** Drops the page being drawn, so it cannot land on what is shown next. */
  const cancel = useCallback((): void => {
    renderGenRef.current += 1;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;
  }, []);

  /** Resizes the picture already drawn, which is quick and blurred until the page is drawn again. */
  const stretchTo = useCallback((scale: number): void => {
    const page = drawnPageRef.current;
    if (!page) return;
    const { width, height } = page.getViewport({ scale });
    for (const layer of [canvasRef.current, textLayerRef.current]) {
      if (!layer) continue;
      layer.style.width = `${width}px`;
      layer.style.height = `${height}px`;
    }
    textLayerRef.current?.style.setProperty('--scale-factor', scale.toString());
    setCanvasDimensions({ width, height });
    setCurrentScale(scale);
  }, []);

  return {
    canvasRef,
    textLayerRef,
    drawnPageRef,
    size: canvasDimensions,
    scale: currentScale,
    text: drawnText,
    isTextLayerReady,
    draw,
    cancel,
    stretchTo,
    followSplit,
  };
}
