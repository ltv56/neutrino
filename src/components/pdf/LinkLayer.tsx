import React, { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist';
import { linkAt, readLinks, type PdfLink } from '@/lib/pdfLinks';
import { placeTooltip } from '@/lib/tooltipPosition';
import { log } from '@/lib/logger';

interface LinkLayerProps {
  /** The page on screen. Give the layer a key per page: its links are read once. */
  page: PDFPageProxy;
  viewport: PageViewport;
  width: number;
  height: number;
  onOpen: (link: PdfLink) => void;
}

const ADDRESS_DELAY_MS = 450;
// These float over the page and take their own clicks
const CONTROLS = '[role="toolbar"],[role="menu"],[data-marker],[data-comment-card]';

const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;

function boxOf(viewport: PageViewport, { rect }: PdfLink): React.CSSProperties {
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([...rect]) as number[];
  return {
    left: percent(Math.min(x1, x2), viewport.width),
    top: percent(Math.min(y1, y2), viewport.height),
    width: percent(Math.abs(x2 - x1), viewport.width),
    height: percent(Math.abs(y2 - y1), viewport.height),
  };
}

/** The address of a web link: a PDF may write one thing and link to another. */
const LinkAddress: React.FC<{ url: string; anchorRef: RefObject<HTMLElement | null> }> = ({ url, anchorRef }) => {
  const [isShown, setIsShown] = useState(false);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setIsShown(true), ADDRESS_DELAY_MS);
    const hide = (): void => {
      window.clearTimeout(timer);
      setIsShown(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') hide();
    };
    const { document } = window;
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);

  useLayoutEffect(() => {
    const tip = tipRef.current;
    const anchor = anchorRef.current;
    if (!tip || !anchor) return;
    const { left, top } = placeTooltip(
      anchor.getBoundingClientRect(),
      { width: tip.offsetWidth, height: tip.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      'top'
    );
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }, [isShown, anchorRef]);

  if (!isShown) return null;
  return createPortal(
    <div ref={tipRef} role="tooltip" className="tooltip motion-tooltip">
      <span className="line-clamp-6">{url}</span>
    </div>,
    window.document.body
  );
};

/**
 * Makes the links of a page work. Like the highlights it tests coordinates on the page container:
 * an element over the text would stop a selection from starting on a link.
 */
const LinkLayer: React.FC<LinkLayerProps> = ({ page, viewport, width, height, onOpen }) => {
  const [links, setLinks] = useState<PdfLink[]>([]);
  const [hovered, setHovered] = useState<PdfLink | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });

  useEffect(() => {
    let isStale = false;
    page.getAnnotations().then(
      (annotations) => {
        if (!isStale) setLinks(readLinks(annotations));
      },
      (err) => log.error('Failed to read the links of a page:', err)
    );
    return () => {
      isStale = true;
    };
  }, [page]);

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host || links.length === 0) return;

    const linkUnder = (e: MouseEvent): PdfLink | undefined => {
      if ((e.target as Element).closest(CONTROLS)) return undefined;
      // measured, so it also holds while a zoom stretches the page
      const box = layer.getBoundingClientRect();
      const [x, y] = viewport.convertToPdfPoint(
        ((e.clientX - box.left) / box.width) * viewport.width,
        ((e.clientY - box.top) / box.height) * viewport.height
      ) as number[];
      return linkAt(links, x, y);
    };
    const hover = (link: PdfLink | undefined): void => {
      host.classList.toggle('over-link', link !== undefined);
      setHovered(link ?? null);
    };
    const onMove = (e: MouseEvent): void => hover(e.buttons === 0 ? linkUnder(e) : undefined);
    const onLeave = (): void => hover(undefined);
    const onClick = (e: MouseEvent): void => {
      const selection = window.getSelection();
      // the second click of a double click could land on a link of the page the first one opened
      if (e.detail > 1 || (selection && !selection.isCollapsed)) return;
      const link = linkUnder(e);
      if (!link) return;
      e.preventDefault(); // tells the highlights below that the click is taken
      onOpenRef.current(link);
    };

    host.addEventListener('mousemove', onMove);
    host.addEventListener('mouseleave', onLeave);
    host.addEventListener('click', onClick, true);
    return () => {
      host.classList.remove('over-link');
      host.removeEventListener('mousemove', onMove);
      host.removeEventListener('mouseleave', onLeave);
      host.removeEventListener('click', onClick, true);
    };
  }, [links, viewport]);

  return (
    <div
      ref={layerRef}
      aria-hidden
      className="absolute top-0 pointer-events-none"
      // over the page canvas, which sits 16px in
      style={{ left: 16, width, height, zIndex: 3, mixBlendMode: 'multiply' }}
    >
      {hovered && <div ref={hoverRef} className="pdf-link-hover" style={boxOf(viewport, hovered)} />}
      {hovered && 'url' in hovered && <LinkAddress key={hovered.rect.join()} url={hovered.url} anchorRef={hoverRef} />}
    </div>
  );
};

export default LinkLayer;
