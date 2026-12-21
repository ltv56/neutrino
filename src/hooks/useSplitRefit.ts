import { useCallback, useRef, type RefObject } from 'react';

interface Size {
  width: number;
  height: number;
}

interface SplitRefitOptions {
  containerRef: RefObject<HTMLElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  pageRef: RefObject<HTMLElement | null>;
  /** The size the page will be drawn at in the container as it is now. */
  targetSize: () => Size | undefined;
}

const PADDING = 16; // of the scroll container

// where the viewer centres a page of this size
const place = (box: DOMRect, pane: Size, page: Size): { left: number; top: number } => ({
  left: box.left + (pane.width - page.width) / 2,
  top: box.top + Math.max(PADDING, (pane.height - page.height) / 2),
});

// the pane sliding in (CSS) or back out (the exit clone)
const isSlide = (a: Animation): boolean =>
  a.id === 'split-slide' || (a instanceof CSSAnimation && a.animationName === 'splitPaneIn');

/**
 * While the split slides, the drawn page resizes along with it by transform only: drawing it again then would
 * stall the slide. The caller redraws when `follow` resolves and calls `release` once the new page is on screen.
 */
export function useSplitRefit({ containerRef, canvasRef, pageRef, targetSize }: SplitRefitOptions): {
  follow: (before: Size) => Promise<unknown> | undefined;
  release: () => void;
} {
  const running = useRef<Animation | null>(null);
  const target = useRef(targetSize);
  target.current = targetSize;

  const release = useCallback((): void => {
    running.current?.cancel();
    running.current = null;
  }, []);

  const follow = useCallback(
    (before: Size): Promise<unknown> | undefined => {
      const slide = document.getAnimations().find((a) => isSlide(a) && a.playState === 'running');
      if (!slide) return undefined;

      const container = containerRef.current;
      const canvas = canvasRef.current;
      const wrap = pageRef.current;
      const size = target.current();
      if (!container || !canvas || !wrap || !size || !slide.effect) return slide.finished;

      const box = container.getBoundingClientRect();
      const drawn = { width: canvas.offsetWidth, height: canvas.offsetHeight };
      // on screen now: mid-way through an earlier call, or where it sat before the pane narrowed
      const from = running.current ? canvas.getBoundingClientRect() : { ...place(box, before, drawn), width: drawn.width };
      release();
      const laidOut = canvas.getBoundingClientRect();
      const to = place(box, { width: container.clientWidth, height: container.clientHeight }, size);

      const at = (left: number, top: number, width: number): string =>
        `translate(${left - laidOut.left}px, ${top - laidOut.top}px) scale(${width / drawn.width})`;
      wrap.style.transformOrigin = `${canvas.offsetLeft}px ${canvas.offsetTop}px`;
      const timing = slide.effect.getComputedTiming();
      const left = Number(timing.duration) - Number(slide.currentTime ?? 0);
      const animation = wrap.animate(
        [{ transform: at(from.left, from.top, from.width) }, { transform: at(to.left, to.top, size.width) }],
        // a CSS animation keeps its curve on the keyframes, so its own easing reads as linear
        { duration: Math.max(left, 0), easing: slide.id ? timing.easing : 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }
      );
      animation.oncancel = () => {
        wrap.style.transformOrigin = '';
      };
      running.current = animation;
      return slide.finished;
    },
    [containerRef, canvasRef, pageRef, release]
  );

  return { follow, release };
}
