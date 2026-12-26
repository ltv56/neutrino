// One tooltip for the whole app: put data-tooltip on an element, in React or in plain DOM.
// Options: data-tooltip-placement, data-tooltip-delay, data-tooltip-truncated (only when cut off).
// An empty data-tooltip hides the tooltip of a parent.
import { tooltipDelay } from '@/lib/tooltipDelay';
import { placeTooltip, type TooltipPlacement, type TooltipSide } from '@/lib/tooltipPosition';

const DELAY_MS = 450;
const ORIGIN: Record<TooltipSide, string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

let anchor: HTMLElement | null = null;
let shown: HTMLDivElement | null = null;
let timer: number | undefined;
let lastClosedAt = -Infinity;
let removal: MutationObserver | null = null;

function hide(): void {
  window.clearTimeout(timer);
  removal?.disconnect();
  if (shown) {
    shown.remove();
    shown = null;
    lastClosedAt = performance.now();
  }
}

function show(target: HTMLElement, instant: boolean): void {
  const text = target.dataset.tooltip;
  if (!text || !target.isConnected) return;
  if (target.closest('[data-peeking]')) return; // the preview is already there, with the title
  if ('tooltipTruncated' in target.dataset && target.scrollWidth <= target.clientWidth) return;

  const tip = document.createElement('div');
  tip.className = instant ? 'tooltip' : 'tooltip motion-tooltip';
  tip.setAttribute('role', 'tooltip');
  // textContent: titles of notes and documents are untrusted
  tip.textContent = text;
  document.body.appendChild(tip);
  const { left, top, side } = placeTooltip(
    target.getBoundingClientRect(),
    { width: tip.offsetWidth, height: tip.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    (target.dataset.tooltipPlacement ?? 'top') as TooltipPlacement
  );
  Object.assign(tip.style, { left: `${left}px`, top: `${top}px`, transformOrigin: ORIGIN[side] });
  shown = tip;
  // no leave event fires when the element under the pointer is removed
  removal = new MutationObserver(() => {
    if (!target.isConnected) leave();
  });
  removal.observe(document.body, { childList: true, subtree: true });
}

function enter(next: HTMLElement | null): void {
  if (next === anchor) return;
  hide();
  anchor = next;
  if (!next) return;
  const wait = tooltipDelay(Number(next.dataset.tooltipDelay ?? DELAY_MS), lastClosedAt, performance.now());
  timer = window.setTimeout(() => show(next, wait === 0), wait);
}

function leave(): void {
  hide();
  anchor = null;
}

const anchorOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>('[data-tooltip]') : null;

export function installTooltips(): void {
  document.addEventListener('pointerover', (e) => {
    if (!e.buttons) enter(anchorOf(e.target)); // not while dragging
  });
  document.addEventListener('pointerout', (e) => {
    if (!e.relatedTarget) leave(); // left the window
  });
  // keyboard focus only: a clicked button is focused too, and its tooltip should stay closed
  document.addEventListener('focusin', (e) => {
    if ((e.target as Element).matches(':focus-visible')) enter(anchorOf(e.target));
  });
  // keep the anchor: a click moves focus away, and the pointer still on it must not reopen it
  document.addEventListener('focusout', (e) => {
    if (anchor?.contains(e.target as Node)) hide();
  });
  // pressing or scrolling closes it until the pointer reaches another element
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (e) => (e.key === 'Escape' || e.key === ' ') && hide(), true);
  // only a scroll that moves the tooltip; a pending one is placed when it shows
  document.addEventListener('scroll', (e) => {
    if (shown && (e.target as Node).contains(anchor)) hide();
  }, true);
}
