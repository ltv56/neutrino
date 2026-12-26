import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { linkTextOf } from '@/components/ui/markdown-editor/linkTextOf';
import { LAYOUT } from '@/constants/layout';
import { OVERLAYS } from '@/lib/pdfShortcuts';
import { placeAtLink } from '@/lib/peek';
import { linkPeekTrigger } from '@/lib/peekPreferences';
import { readWikiLink } from '@/lib/wikilink';
import { findLinkTarget, openLinkTarget, type LinkTarget } from '@/services/linkTarget';
import PeekBox from './PeekBox';
import PeekCard from './PeekCard';
import { cardSize } from './cardSize';

const LINK = '.cm-wikilink-text';
const OPEN_MS = 400;
const LEAVE_MS = 250; // time to cross the gap to the card
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

interface Shown {
  link: HTMLElement;
  // kept, because the note may draw the link again while the card is open
  at: DOMRect;
  name: string;
  target: LinkTarget | null;
}

// A link that wraps has one box per line
function boxUnder(link: HTMLElement, y: number): DOMRect {
  const boxes = [...link.getClientRects()];
  return boxes.find((box) => y >= box.top && y <= box.bottom) ?? link.getBoundingClientRect();
}

function cardTarget({ name, target }: Shown): string {
  if (!target) return `missing:${name}`;
  if (target.kind === 'note') return `note:${target.id}`;
  // the page that opening the link goes to
  return `document:${target.id}#${target.page ?? 1}${target.highlightId ? `@${target.highlightId}` : ''}`;
}

/** The quick preview of a [[link]] in a note, on hover. */
const LinkPeek: React.FC = () => {
  const [shown, setShown] = useState<Shown | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const shownRef = useRef<Shown | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const show = useCallback((next: Shown | null): void => {
    shownRef.current = next;
    setContentHeight(null);
    setShown(next);
  }, []);

  useEffect(() => {
    let hovered: HTMLElement | null = null;
    let pointer = { x: -1, y: -1 };
    let turn = 0;
    let openTimer: number | undefined;
    let leaveTimer: number | undefined;

    const cancelOpen = (): void => {
      turn += 1;
      window.clearTimeout(openTimer);
    };
    const stay = (): void => {
      window.clearTimeout(leaveTimer);
      leaveTimer = undefined;
    };
    const close = (): void => {
      cancelOpen();
      stay();
      if (shownRef.current) show(null);
    };
    const leave = (): void => {
      if (shownRef.current) leaveTimer ??= window.setTimeout(close, LEAVE_MS);
    };

    const open = async (link: HTMLElement): Promise<void> => {
      const text = linkTextOf(link);
      // a preview opened with Space was asked for, so it stays
      if (text === null || document.querySelector(`${OVERLAYS}, [data-peeking]`)) return;
      cancelOpen();
      const mine = turn;
      try {
        const target = await findLinkTarget(text);
        if (mine !== turn || !link.matches(':hover')) return;
        stay();
        show({ link, at: boxUnder(link, pointer.y), name: readWikiLink(text).title, target });
      } catch (err) {
        console.error('[peek]', err);
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      // text moving under a still pointer also sends moves
      if (e.clientX === pointer.x && e.clientY === pointer.y) return;
      pointer = { x: e.clientX, y: e.clientY };
      if (e.buttons) return cancelOpen();
      const at = e.target as Element;
      const isInCard = boxRef.current?.contains(at) ?? false;
      const link = isInCard ? null : at.closest<HTMLElement>(LINK);
      if (isInCard || (link && link === shownRef.current?.link)) stay();
      else leave();
      if (link === hovered) return;
      hovered = link;
      cancelOpen();
      if (!link || link === shownRef.current?.link) return;
      if (linkPeekTrigger() === 'hover') openTimer = window.setTimeout(() => void open(link), OPEN_MS);
      else if (e.ctrlKey || e.metaKey) void open(link);
    };
    const onPointerOut = (e: PointerEvent): void => {
      if (e.relatedTarget) return; // still in the window
      hovered = null;
      cancelOpen();
      leave();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (MODIFIERS.has(e.key)) {
        const isAsking = (e.key === 'Control' || e.key === 'Meta') && !e.repeat && linkPeekTrigger() === 'ctrl';
        if (isAsking && hovered?.matches(':hover') && hovered !== shownRef.current?.link) void open(hovered);
        return;
      }
      if (e.key === 'Escape' && shownRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
      close();
    };
    const onPointerDown = (e: PointerEvent): void => {
      if (!boxRef.current?.contains(e.target as Node)) close();
    };
    const onScroll = (e: Event): void => {
      if (shownRef.current && (e.target as Node).contains(shownRef.current.link)) close();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerout', onPointerOut);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(leaveTimer);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [show]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!shown || !box) return;
    const { full, height: wanted } = cardSize(box, contentHeight);
    const view = { width: window.innerWidth, height: window.innerHeight, top: LAYOUT.TITLEBAR_HEIGHT };
    const { left, top, width, height } = placeAtLink(shown.at, full, view, wanted);
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }, [shown, contentHeight]);

  if (!shown) return null;
  const { target } = shown;
  const onOpen = (): void => {
    show(null);
    if (target) openLinkTarget(target);
  };
  return (
    <PeekBox boxRef={boxRef}>
      <PeekCard
        target={cardTarget(shown)}
        openKey="Ctrl+click"
        onOpen={target ? onOpen : undefined}
        onHeight={setContentHeight}
      />
    </PeekBox>
  );
};

export default LinkPeek;
