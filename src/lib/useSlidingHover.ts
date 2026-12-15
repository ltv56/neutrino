import { useEffect, type RefObject } from 'react';
import { hoverIndicatorBox } from '@/lib/slidingHover';

const SLIDE_MS = 120;

// One indicator element follows the hovered item, so the hover background glides between items.
// The container must be positioned and hold the indicator as its first child.
export const useSlidingHover = (
  containerRef: RefObject<HTMLElement | null>,
  indicatorRef: RefObject<HTMLElement | null>,
  itemSelector: string
): void => {
  useEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;

    const hide = (): void => {
      visible = false;
      indicator.style.opacity = '0';
    };

    const show = (item: HTMLElement): void => {
      const box = hoverIndicatorBox(
        item.getBoundingClientRect(),
        container.getBoundingClientRect(),
        { left: container.scrollLeft, top: container.scrollTop }
      );
      // The first hover appears in place instead of flying in from the previous position.
      const glide = visible && !reduceMotion.matches;
      indicator.style.transition = glide
        ? `transform ${SLIDE_MS}ms ease-out, width ${SLIDE_MS}ms ease-out, height ${SLIDE_MS}ms ease-out, opacity ${SLIDE_MS}ms ease-out`
        : 'none';
      indicator.style.transform = `translate(${box.x}px, ${box.y}px)`;
      indicator.style.width = `${box.width}px`;
      indicator.style.height = `${box.height}px`;
      indicator.style.borderRadius = getComputedStyle(item).borderRadius;
      indicator.style.opacity = '1';
      visible = true;
    };

    const handleOver = (e: PointerEvent): void => {
      const item = (e.target as Element | null)?.closest<HTMLElement>(itemSelector);
      if (!item || !container.contains(item) || item.matches(':disabled, [aria-disabled="true"]')) {
        hide();
        return;
      }
      show(item);
    };

    container.addEventListener('pointerover', handleOver);
    container.addEventListener('pointerleave', hide);
    return () => {
      container.removeEventListener('pointerover', handleOver);
      container.removeEventListener('pointerleave', hide);
    };
  }, [containerRef, indicatorRef, itemSelector]);
};
