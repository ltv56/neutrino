import { useEffect, useRef, type RefObject } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from '@/constants/pdfZoom';
import { wheelZoom } from '@/lib/quoteView';

const RANGE = { min: MIN_ZOOM, max: MAX_ZOOM };
const SETTLE_MS = 150;

interface Point {
  x: number;
  y: number;
}

interface PdfWheelZoomOptions {
  containerRef: RefObject<HTMLElement | null>;
  /** The page sits in the container; the listener is attached when this turns true. */
  isReady: boolean;
  /** Scale of the page on screen, none while another page is being drawn. */
  getScale: () => number | undefined;
  /** Resizes the picture on screen; `isNewPoint` is false while the pointer stays where the last step was. */
  zoomTo: (scale: number, pointer: Point, isNewPoint: boolean) => void;
  /** The wheel stopped: time to draw the page sharp. */
  settle: () => void;
}

/** Ctrl+wheel, and a touchpad pinch, which Chromium reports as Ctrl+wheel. */
export function usePdfWheelZoom({ containerRef, isReady, ...actions }: PdfWheelZoomOptions): void {
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!isReady || !container) return;
    let frame: number | undefined;
    let timer: number | undefined;
    let next: { scale: number; at: Point } | undefined;
    let last: Point | undefined;

    const step = (): void => {
      frame = undefined;
      if (!next) return;
      const { scale, at } = next;
      next = undefined;
      // the page may have been turned since the wheel moved
      if (actionsRef.current.getScale() === undefined) return;
      actionsRef.current.zoomTo(scale, at, last?.x !== at.x || last.y !== at.y);
      last = at;
    };

    const handleWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const from = next?.scale ?? actionsRef.current.getScale();
      if (from === undefined) return;
      // rounded so that the same steps back end on the same zoom
      const scale = Math.round(wheelZoom(from, e.deltaY, RANGE) * 1e4) / 1e4;
      if (scale === from) return;
      next = { scale, at: { x: e.clientX, y: e.clientY } };
      frame ??= requestAnimationFrame(step);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        last = undefined;
        actionsRef.current.settle();
      }, SETTLE_MS);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [containerRef, isReady]);
}
