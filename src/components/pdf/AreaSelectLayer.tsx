import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { areaBetween } from '@/lib/areaSelection';
import type { Rect } from '@/lib/highlightGeometry';
import { OVERLAYS } from '@/lib/pdfShortcuts';

interface AreaSelectLayerProps {
  /** The scrolling box around the page. */
  containerRef: RefObject<HTMLElement | null>;
  /** Size of the page on screen, and how much larger that is than the PDF page. */
  width: number;
  height: number;
  scale: number;
  /** The next drag draws a box. Alt + drag does so at any time. */
  isPicking: boolean;
  /** A box waiting for the reader to say what to do with it. */
  picked: Rect | null;
  onPick: (area: Rect) => void;
  onCancel: () => void;
}

// These float over the page and take their own clicks
const CONTROLS = '[role="toolbar"],[role="menu"],[data-marker],[data-comment-card]';

const swallow = (e: Event): void => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * Draws a box over a figure. It listens on the scrolling box, ahead of the page, so while a box
 * is being drawn neither the text, the links nor the highlights see the mouse.
 */
const AreaSelectLayer: React.FC<AreaSelectLayerProps> = ({ containerRef, width, height, scale, isPicking, picked, onPick, onCancel }) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<Rect | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const latest = useRef({ width, height, scale, isPicking, onPick });
  useEffect(() => {
    latest.current = { width, height, scale, isPicking, onPick };
  });
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const layer = layerRef.current;
    if (!container || !layer) return;

    // measured on every move, so scrolling or zooming during a drag keeps the first corner on its spot
    const pointOf = (e: MouseEvent): { x: number; y: number } => {
      const box = layer.getBoundingClientRect();
      const now = latest.current;
      return {
        x: ((e.clientX - box.left) / box.width) * (now.width / now.scale),
        y: ((e.clientY - box.top) / box.height) * (now.height / now.scale),
      };
    };
    const areaTo = (from: { x: number; y: number }, e: MouseEvent): Rect | null => {
      const now = latest.current;
      return areaBetween(from, pointOf(e), { width: now.width / now.scale, height: now.height / now.scale });
    };

    const onDown = (e: MouseEvent): void => {
      if (e.button !== 0 || !(latest.current.isPicking || (e.altKey && !e.ctrlKey))) return;
      if ((e.target as Element).closest(CONTROLS)) return;
      const box = layer.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
      swallow(e);
      window.getSelection()?.removeAllRanges();
      const from = pointOf(e);
      setIsDragging(true);

      const onMove = (move: MouseEvent): void => {
        swallow(move);
        // released outside the window
        if (move.buttons === 0) stop();
        else setDrawn(areaTo(from, move));
      };
      const onUp = (up: MouseEvent): void => {
        swallow(up);
        stop();
        // the click that follows would open a link or a comment under the box
        window.addEventListener('click', swallow, true);
        window.setTimeout(() => window.removeEventListener('click', swallow, true));
        const area = areaTo(from, up);
        if (area) latest.current.onPick(area);
      };
      const stop = (): void => {
        window.removeEventListener('mousemove', onMove, true);
        window.removeEventListener('mouseup', onUp, true);
        stopRef.current = null;
        setDrawn(null);
        setIsDragging(false);
      };
      stopRef.current = stop;
      window.addEventListener('mousemove', onMove, true);
      window.addEventListener('mouseup', onUp, true);
    };
    const onHover = (e: MouseEvent): void => {
      if (latest.current.isPicking && !(e.target as Element).closest(CONTROLS)) e.stopPropagation();
    };

    container.addEventListener('mousedown', onDown, true);
    container.addEventListener('mousemove', onHover, true);
    return () => {
      stopRef.current?.();
      container.removeEventListener('mousedown', onDown, true);
      container.removeEventListener('mousemove', onHover, true);
    };
  }, [containerRef]);

  const isActive = isPicking || isDragging || picked !== null;
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  });
  useEffect(() => {
    if (!isActive) return;
    // Captured, so nothing else spends this Esc
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || window.document.querySelector(OVERLAYS)) return;
      swallow(e);
      stopRef.current?.();
      onCancelRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isActive]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !(isPicking || isDragging)) return;
    container.classList.add('picking-area');
    return () => container.classList.remove('picking-area');
  }, [containerRef, isPicking, isDragging]);

  const box = drawn ?? picked;
  return (
    <div ref={layerRef} aria-hidden className="absolute top-0 left-4 pointer-events-none" style={{ width, height, zIndex: 4 }}>
      {box && (
        <div
          className="pdf-area-box"
          style={{ left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale }}
        />
      )}
    </div>
  );
};

export default AreaSelectLayer;
