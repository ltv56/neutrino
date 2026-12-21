import { useCallback, type RefCallback } from 'react';

const EXIT_MS = 140;

export interface ExitOptions {
  ms?: number;
  easing?: string;
  id?: string; // to find the running animation and move other things with it
  // Replaces the default fade, e.g. to slide a panel out.
  keyframes?: Keyframe[];
  // For a flex child: the clone is pinned over the spot the element left, so it takes no layout space.
  overlay?: boolean;
}

const copyCanvases = (from: HTMLElement, to: HTMLElement): void => {
  const target = to.querySelectorAll('canvas');
  from.querySelectorAll('canvas').forEach((canvas, i) => {
    try {
      target[i]?.getContext('2d')?.drawImage(canvas, 0, 0);
    } catch {
      // a canvas that cannot be read stays blank
    }
  });
};

// A popup unmounts the moment its parent stops rendering it. Leave a clone behind that animates out,
// so no caller needs to keep the popup mounted. Only for overlays (fixed/absolute) or with `overlay`:
// the clone must not take layout space.
const exitGhost = (el: HTMLElement, options: ExitOptions): void => {
  const parent = el.parentNode;
  if (!parent || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const position = getComputedStyle(el).position;
  if (!options.overlay && position !== 'absolute' && position !== 'fixed') return;

  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.setAttribute('data-exit-ghost', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.pointerEvents = 'none';
  ghost.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  ghost.removeAttribute('id');
  if (options.overlay) {
    Object.assign(ghost.style, {
      position: 'absolute',
      left: `${el.offsetLeft}px`,
      top: `${el.offsetTop}px`,
      width: `${el.offsetWidth}px`,
      height: `${el.offsetHeight}px`,
    });
  }
  copyCanvases(el, ghost);
  parent.insertBefore(ghost, el.nextSibling);

  const keyframes = options.keyframes ?? [{ opacity: getComputedStyle(el).opacity }, { opacity: '0' }];
  const exit = ghost.animate(keyframes, {
    id: options.id,
    duration: options.ms ?? EXIT_MS,
    easing: options.easing ?? 'ease-in',
    fill: 'forwards',
  });
  exit.onfinish = () => ghost.remove();
  exit.oncancel = () => ghost.remove();
};

// Ref for the root element of a popup. `forward` keeps an existing ref object in sync.
// Pass module-level constants as `options`: a new object each render would re-create the ref.
export const useExitFade = <T extends HTMLElement>(
  forward?: { current: T | null },
  options: ExitOptions = DEFAULT_OPTIONS
): RefCallback<T> =>
  useCallback(
    (el: T | null) => {
      if (!el) return;
      if (forward) forward.current = el;
      // StrictMode mounts, unmounts and remounts at once; a popup gone within a frame needs no exit.
      let shown = false;
      const frame = requestAnimationFrame(() => {
        shown = true;
      });
      return () => {
        cancelAnimationFrame(frame);
        if (forward && forward.current === el) forward.current = null;
        if (shown) exitGhost(el, options);
      };
    },
    [forward, options]
  );

const DEFAULT_OPTIONS: ExitOptions = {};
