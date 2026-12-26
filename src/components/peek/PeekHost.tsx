import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LAYOUT } from '@/constants/layout';
import { peekKey, peekSize, placeBesidePanel, placePeek } from '@/lib/peek';
import { chosenPeekSize } from '@/lib/peekPreferences';
import { isEditableEventTarget, OVERLAYS } from '@/lib/pdfShortcuts';
import { useExitFade } from '@/lib/useExitFade';
import PeekCard from './PeekCard';

// A row opts in with data-peek="document:<id>" or "note:<id>"; clicking it must open the same thing.
const ROW = '[data-peek]';
// A list that keeps the focus in its text field marks the current row with this, and tells when it changes
const SELECTED = '[data-peek-selected]';
// A centered panel that moves aside for the card
const PANEL = '[data-peek-panel]';
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

const rowOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(ROW) : null;

interface Size {
  width: number;
  height: number;
}

function moveAside(panel: HTMLElement, size: Size, view: Size): Size & { left: number; top: number } {
  panel.style.maxWidth = ''; // measured at its own width
  const placed = placeBesidePanel({ width: panel.offsetWidth, top: panel.offsetTop }, size, view);
  const shift = placed.panel.left - (view.width - placed.panel.width) / 2;
  Object.assign(panel.style, { maxWidth: `${placed.panel.width}px`, translate: `${shift}px` });
  return placed.card;
}

/** The one quick preview of the app. It belongs to a row, and the focus stays there. */
const PeekHost: React.FC = () => {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const exitFadeRef = useExitFade(boxRef);
  const rowRef = useRef<HTMLElement | null>(null);
  // Stays on while the arrows pass a row with nothing to preview, such as a folder
  const isOnRef = useRef(false);
  const returnToRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  const show = useCallback((next: HTMLElement | null): void => {
    rowRef.current = next;
    setRow(next);
  }, []);

  const close = useCallback(
    (returnFocus: boolean): void => {
      isOnRef.current = false;
      show(null);
      if (panelRef.current) Object.assign(panelRef.current.style, { maxWidth: '', translate: '' });
      panelRef.current = null;
      if (returnFocus && returnToRef.current?.isConnected) returnToRef.current.focus({ preventScroll: true });
      returnToRef.current = null;
    },
    [show]
  );

  const open = useCallback(
    (next: HTMLElement): void => {
      const before = document.activeElement;
      next.focus({ preventScroll: true });
      returnToRef.current = before instanceof HTMLElement && before !== next && before !== document.body ? before : null;
      isOnRef.current = true;
      setContentHeight(null);
      show(next);
    },
    [show]
  );

  useEffect(() => {
    // Whichever moved last, the pointer or the keyboard, says which row is meant
    let isPointerLast = false;
    let pointer = { x: -1, y: -1 };
    const onPointerMove = (e: PointerEvent): void => {
      // a list scrolling under a still pointer also sends moves
      if (e.clientX === pointer.x && e.clientY === pointer.y) return;
      pointer = { x: e.clientX, y: e.clientY };
      isPointerLast = true;
    };
    const onWheel = (): void => {
      isPointerLast = true;
    };

    const rowMeant = (target: EventTarget | null): HTMLElement | null => {
      if (document.querySelector(OVERLAYS)) return null;
      const hovered = isPointerLast ? document.querySelector<HTMLElement>(`${ROW}:hover`) : null;
      if (hovered) return hovered;
      // not a button inside the row: Space presses that
      return target instanceof HTMLElement && target.matches(ROW) ? target : null;
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      const current = rowRef.current;
      const isTyping = isEditableEventTarget(e.target as HTMLElement | null);
      const action = peekKey(e, current !== null, isTyping);
      if (e.key !== ' ' && !MODIFIERS.has(e.key)) isPointerLast = false;
      if (e.key === 'Escape' && !current && isOnRef.current) close(false);
      if (action === null) {
        if (!isOnRef.current || MODIFIERS.has(e.key)) return;
        // Enter opens the row by itself; a shortcut may change what is under the preview
        if ((e.key === 'Enter' && current) || ((e.ctrlKey || e.metaKey) && !isTyping)) close(false);
        return;
      }
      if (current) {
        if (e.key === ' ' && boxRef.current?.contains(e.target as Node)) return;
        if (action === 'close') close(true);
      } else {
        const next = isTyping ? document.querySelector<HTMLElement>(SELECTED) : rowMeant(e.target);
        if (!next && !(isTyping && isOnRef.current)) return;
        if (!next) close(false);
        else if (action === 'open') open(next);
      }
      // captured, so a floating sidebar or the row does not take the key as well
      e.preventDefault();
      e.stopPropagation();
    };

    const onFocusIn = (e: FocusEvent): void => {
      if (!isOnRef.current || boxRef.current?.contains(e.target as Node)) return;
      const next = rowOf(e.target);
      if (!next && !(e.target as Element).closest('[data-sidebar-row]')) return close(false);
      if (next !== rowRef.current) returnToRef.current = null;
      show(next);
    };
    const onPointerDown = (e: PointerEvent): void => {
      if (!isOnRef.current || boxRef.current?.contains(e.target as Node)) return;
      if (!(e.target as Element).closest('[data-peek-toggle]')) close(false);
    };
    const onResize = (): void => close(false);
    const onOpenRequest = (e: Event): void => {
      const next = rowOf((e as CustomEvent<{ from: Element }>).detail.from);
      if (next) open(next);
    };
    const onToggle = (): void => {
      const next = document.querySelector<HTMLElement>(SELECTED);
      if (isOnRef.current) close(false);
      else if (next) open(next);
    };
    const onSelection = (e: Event): void => {
      if (!isOnRef.current) return;
      const { isListOpen } = (e as CustomEvent<{ isListOpen: boolean }>).detail;
      if (isListOpen) show(document.querySelector<HTMLElement>(SELECTED));
      else if (panelRef.current) close(false);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('peek:open', onOpenRequest);
    window.addEventListener('peek:toggle', onToggle);
    window.addEventListener('peek:selection', onSelection);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('peek:open', onOpenRequest);
      window.removeEventListener('peek:toggle', onToggle);
      window.removeEventListener('peek:selection', onSelection);
    };
  }, [open, close, show]);

  useLayoutEffect(() => {
    if (!row) return;
    row.dataset.peeking = 'true';
    const place = (): void => {
      const box = boxRef.current;
      if (!box) return;
      const size = peekSize(chosenPeekSize(), window.innerHeight);
      const around = box.offsetHeight - box.querySelector<HTMLElement>('.peek-body')!.offsetHeight;
      const wanted = contentHeight === null ? size.height : contentHeight + around;
      const fitted = { width: size.width, height: Math.min(size.height, wanted) };
      const view = { width: window.innerWidth, height: window.innerHeight, top: LAYOUT.TITLEBAR_HEIGHT };
      const panel = row.closest<HTMLElement>(PANEL);
      if (panel) panelRef.current = panel;
      const { left, top, width, height } = panel
        ? moveAside(panel, fitted, view)
        : placePeek(row.getBoundingClientRect(), fitted, view);
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    };
    place();
    const onScroll = (e: Event): void => {
      if ((e.target as Node).contains(row)) place();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      delete row.dataset.peeking;
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [row, contentHeight]);

  const target = row?.dataset.peek;
  if (!row || !target) return null;
  return createPortal(
    <div
      ref={exitFadeRef}
      role="region"
      aria-label="Quick preview"
      className="quote-peek peek motion-popover"
      // a click in the preview must not take the focus off the row
      onMouseDown={(e) => e.preventDefault()}
    >
      <PeekCard
        target={target}
        onOpen={() => {
          close(false);
          row.click();
        }}
        onHeight={setContentHeight}
      />
    </div>,
    document.body
  );
};

export default PeekHost;
