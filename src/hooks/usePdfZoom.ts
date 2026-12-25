import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '@/constants/pdfZoom';
import type { PdfView } from '@/lib/pdfViews';

type ZoomMode = PdfView['zoomMode'];

export interface Point {
  x: number;
  y: number;
}

/** A spot of the page to grow or shrink from once the new scale is drawn. */
interface Spot {
  /** In page units. */
  page: Point;
  /** Where it was on screen. */
  screen: Point;
  scale: number;
  /** 'keep' holds it where it was on screen, 'centre' brings it to the middle of the viewer, 'none' only animates. */
  mode: 'keep' | 'centre' | 'none';
  at: number;
}

interface PdfZoomOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  pageRef: RefObject<HTMLDivElement | null>;
  /** The scale on screen. */
  scale: number;
  requestRender: () => void;
}

/** The zoom of a PDF: fitted or fixed, and what stays in place while it changes. */
export function usePdfZoom({ containerRef, canvasRef, pageRef, scale, requestRender }: PdfZoomOptions) {
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-page');
  const [manualZoom, setManualZoom] = useState(1.0);
  /** The zoom to go back to once the comment picked in the dock is let go. */
  const focusRef = useRef<{ mode: ZoomMode; manual: number; id: string } | null>(null);
  const spotRef = useRef<Spot | null>(null);

  const forgetSpot = useCallback((): void => {
    spotRef.current = null;
  }, []);

  /** Sets the zoom and leaves the place on the page to the caller. */
  const setZoom = useCallback((mode: ZoomMode, manual: number): void => {
    focusRef.current = null;
    spotRef.current = null;
    setZoomMode(mode);
    setManualZoom(manual);
  }, []);

  const holdPoint = useCallback((page: Point, mode: Spot['mode']): void => {
    const drawn = canvasRef.current?.getBoundingClientRect();
    if (!drawn) return;
    spotRef.current = { page, screen: { x: drawn.left + page.x * scale, y: drawn.top + page.y * scale }, scale, mode, at: performance.now() };
  }, [canvasRef, scale]);

  // The page point at the middle of the viewer stays put while the zoom changes
  const zoomTo = useCallback((mode: ZoomMode, manual?: number): void => {
    focusRef.current = null;
    const drawn = canvasRef.current?.getBoundingClientRect();
    const container = containerRef.current;
    if (drawn && container) {
      const box = container.getBoundingClientRect();
      const x = box.left + container.clientWidth / 2 - drawn.left;
      const y = box.top + container.clientHeight / 2 - drawn.top;
      holdPoint({ x: x / scale, y: y / scale }, 'keep');
    }
    setZoomMode(mode);
    if (manual !== undefined) setManualZoom(manual);
    requestRender();
  }, [canvasRef, containerRef, scale, holdPoint, requestRender]);

  const base = zoomMode === 'manual' ? manualZoom : scale;
  const zoomIn = useCallback(() => zoomTo('manual', Math.min(Math.round((base + ZOOM_STEP) * 100) / 100, MAX_ZOOM)), [base, zoomTo]);
  const zoomOut = useCallback(() => zoomTo('manual', Math.max(Math.round((base - ZOOM_STEP) * 100) / 100, MIN_ZOOM)), [base, zoomTo]);
  const fitToPage = useCallback(() => zoomTo('fit-page'), [zoomTo]);
  const fitToWidth = useCallback(() => zoomTo('fit-width'), [zoomTo]);
  const setZoomLevel = useCallback((level: number) => zoomTo('manual', level), [zoomTo]);

  /** Zooms in on a highlight; `leaveFocus` goes back. */
  const focusOn = (id: string, middle: Point | undefined, level: number): void => {
    focusRef.current = { ...(focusRef.current ?? { mode: zoomMode, manual: manualZoom }), id };
    if (middle) holdPoint(middle, 'centre');
    setZoomMode('manual');
    setManualZoom(level);
    requestRender();
  };

  const moveFocus = (id: string): void => {
    if (focusRef.current) focusRef.current.id = id;
  };

  const leaveFocus = useCallback((middleOf: (id: string) => Point | undefined): void => {
    const before = focusRef.current;
    if (!before) return;
    focusRef.current = null;
    const middle = middleOf(before.id);
    if (middle) holdPoint(middle, 'none');
    setZoomMode(before.mode);
    setManualZoom(before.manual);
    requestRender();
  }, [holdPoint, requestRender]);

  // The new scale is on screen: place the spot (kept where it was, or in the middle), then let the page grow or shrink from there.
  useLayoutEffect(() => {
    const spot = spotRef.current;
    const wrap = pageRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!spot || !wrap || !canvas || !container || Math.abs(scale - spot.scale) < 0.001) return;
    spotRef.current = null;
    if (performance.now() - spot.at > 2000) return;
    const cx = spot.page.x * scale;
    const cy = spot.page.y * scale;
    let page = canvas.getBoundingClientRect();
    if (spot.mode !== 'none') {
      const box = container.getBoundingClientRect();
      const targetX = spot.mode === 'centre' ? box.left + container.clientWidth / 2 : spot.screen.x;
      const targetY = spot.mode === 'centre' ? box.top + container.clientHeight / 2 : spot.screen.y;
      container.scrollTop += page.top + cy - targetY;
      container.scrollLeft += page.left + cx - targetX;
      page = canvas.getBoundingClientRect();
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const wrapBox = wrap.getBoundingClientRect();
    wrap.style.transformOrigin = `${page.left - wrapBox.left + cx}px ${page.top - wrapBox.top + cy}px`;
    // The scale moves in log steps so the zoom speed feels even: a straight scale ramp rushes the first moments of a 4x jump.
    const ratio = spot.scale / scale;
    const dx = spot.screen.x - (page.left + cx);
    const dy = spot.screen.y - (page.top + cy);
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
  }, [scale, containerRef, canvasRef, pageRef]);

  return { zoomMode, manualZoom, setZoom, forgetSpot, zoomIn, zoomOut, fitToPage, fitToWidth, setZoomLevel, focusOn, moveFocus, leaveFocus };
}
