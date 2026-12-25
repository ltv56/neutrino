import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PageCitation } from '@/lib/citations/citedAt';
import { placeTooltip } from '@/lib/tooltipPosition';
import CitationCard from './CitationCard';

export interface CitedSpot {
  cited: PageCitation[];
  /** Its place in the layer. */
  box: React.CSSProperties;
}

const OPEN_MS = 400;
// Time to move from the citation into the card
const LEAVE_MS = 250;

/** Opens the card of the citation under the pointer. The pointer can move into it; Esc, a scroll or a click closes it. */
const CitationHover: React.FC<{ spot: CitedSpot | null }> = ({ spot }) => {
  const [open, setOpen] = useState<CitedSpot | null>(null);
  const [isInside, setIsInside] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dismissedRef = useRef<CitedSpot | null>(null);
  const markReady = useCallback(() => setIsReady(true), []);

  const show = useCallback((next: CitedSpot | null): void => {
    setIsReady(false);
    setIsInside(false);
    setOpen(next);
  }, []);
  const dismiss = useCallback((): void => {
    dismissedRef.current = spot;
    show(null);
  }, [spot, show]);

  useEffect(() => {
    if (spot !== dismissedRef.current) dismissedRef.current = null;
    if (spot === open || isInside || (spot && spot === dismissedRef.current)) return;
    const timer = window.setTimeout(() => show(spot), spot ? OPEN_MS : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [spot, open, isInside, show]);

  useEffect(() => {
    if (!open) return;
    const isOutside = (e: Event): boolean => !cardRef.current?.contains(e.target as Node);
    const onOutside = (e: Event): void => {
      if (isOutside(e)) dismiss();
    };
    // captured, so the split view does not take this Esc as well
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    };
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('scroll', onOutside, true);
    window.addEventListener('wheel', onOutside, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('scroll', onOutside, true);
      window.removeEventListener('wheel', onOutside, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, dismiss]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const anchor = anchorRef.current;
    if (!isReady || !card || !anchor) return;
    const { left, top } = placeTooltip(
      anchor.getBoundingClientRect(),
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      'bottom-left'
    );
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }, [open, isReady]);

  if (!open) return null;
  return (
    <>
      <div ref={anchorRef} className="absolute" style={open.box} />
      {createPortal(
        <div
          ref={cardRef}
          role="region"
          aria-label="Cited paper"
          onMouseEnter={() => setIsInside(true)}
          onMouseLeave={() => setIsInside(false)}
          className={`fixed w-[332px] rounded-lg p-3 text-xs leading-normal ${isReady ? 'motion-popover' : 'invisible'}`}
          style={{
            zIndex: 1100,
            maxWidth: 'calc(100vw - 8px)',
            background: 'var(--bg-popup)',
            border: '1px solid var(--pane-focus)',
            boxShadow: 'var(--shadow-popup)',
            color: 'var(--fg-primary)',
          }}
        >
          <CitationCard cited={open.cited} onDone={dismiss} onReady={markReady} />
        </div>,
        window.document.body
      )}
    </>
  );
};

export default CitationHover;
