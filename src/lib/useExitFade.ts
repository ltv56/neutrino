import { useCallback, type RefCallback } from 'react';

const EXIT_MS = 140;

// A popup unmounts the moment its parent stops rendering it. Leave a clone behind that fades out,
// so no caller needs to keep the popup mounted. Only for overlays (fixed/absolute): the clone must not take layout space.
const fadeOutGhost = (el: HTMLElement): void => {
  const parent = el.parentNode;
  if (!parent || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.setAttribute('data-exit-ghost', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.pointerEvents = 'none';
  ghost.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  ghost.removeAttribute('id');
  parent.insertBefore(ghost, el.nextSibling);

  const from = getComputedStyle(el).opacity;
  const fade = ghost.animate([{ opacity: from }, { opacity: '0' }], { duration: EXIT_MS, easing: 'ease-in', fill: 'forwards' });
  fade.onfinish = () => ghost.remove();
  fade.oncancel = () => ghost.remove();
};

// Ref for the root element of a popup. `forward` keeps an existing ref object in sync.
export const useExitFade = <T extends HTMLElement>(forward?: { current: T | null }): RefCallback<T> =>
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
        if (shown) fadeOutGhost(el);
      };
    },
    [forward]
  );
