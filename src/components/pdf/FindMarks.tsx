import React, { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { Util, type PageViewport, type PDFPageProxy } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import type { MatchRef, TextSpan } from '@/lib/pdfFind';
import { textBox, type PageBox } from '@/lib/pdfTextBoxes';

/** The text of the page on screen, as it was drawn. */
export interface DrawnText {
  page: number;
  source: PDFPageProxy;
  content: TextContent;
  viewport: PageViewport;
}

interface FindMarksProps {
  text: DrawnText;
  spans: TextSpan[];
  active: MatchRef | null;
  containerRef: RefObject<HTMLDivElement | null>;
  width: number;
  height: number;
}

interface Box extends PageBox {
  match: number;
}

// The bar floats over this much of the viewer's top
const BAR_SPACE = 48;
const MEASURE_PX = 100;

function measureBoxes({ content, viewport }: DrawnText, spans: TextSpan[]): Box[] {
  const context = window.document.createElement('canvas').getContext('2d');
  if (!context || spans.length === 0) return [];
  context.fontKerning = 'none';
  const items = content.items.filter((item): item is TextItem => 'str' in item);
  // drawing the page has loaded the fonts embedded in the PDF under these names
  const embedded = new Set(Array.from(window.document.fonts, (font) => font.family.replace(/["']/g, '')));

  return spans.flatMap(({ start, end }, match) =>
    items.slice(start.item, end.item + 1).flatMap((item, i, run): Box[] => {
      if (item.str === '') return [];
      const fallback = content.styles[item.fontName]?.fontFamily ?? 'sans-serif';
      const measure = (value: string): number => {
        context.font = `${MEASURE_PX}px "${item.fontName}", ${fallback}`;
        return context.measureText(value).width / MEASURE_PX;
      };
      const placed = {
        str: item.str,
        width: item.width * viewport.scale,
        matrix: Util.transform(viewport.transform, item.transform),
        rtl: item.dir === 'rtl',
      };
      const from = i === 0 ? start.offset : 0;
      const to = i === run.length - 1 ? end.offset : item.str.length;
      return [{ match, ...textBox(placed, from, to, viewport, measure, embedded.has(item.fontName)) }];
    })
  );
}

const percent = (fraction: number): string => `${fraction * 100}%`;

const FindMarks: React.FC<FindMarksProps> = ({ text, spans, active, containerRef, width, height }) => {
  const boxes = useMemo(() => measureBoxes(text, spans), [text, spans]);
  const activeRef = useRef<HTMLDivElement>(null);
  const revealedRef = useRef<MatchRef | null>(null);

  const activeIndex = active?.page === text.page ? active.index : -1;
  const firstOfActive = boxes.findIndex((box) => box.match === activeIndex);

  // Scrolls only for a newly picked match, so a zoom or a scroll afterwards is left alone
  useLayoutEffect(() => {
    const container = containerRef.current;
    const mark = activeRef.current;
    if (!container || !mark || !active || revealedRef.current === active) return;
    revealedRef.current = active;
    const view = container.getBoundingClientRect();
    const box = mark.getBoundingClientRect();
    if (box.top < view.top + BAR_SPACE || box.bottom > view.top + container.clientHeight) {
      container.scrollTop += box.top + box.height / 2 - (view.top + container.clientHeight / 2);
    }
    if (box.left < view.left || box.right > view.left + container.clientWidth) {
      container.scrollLeft += box.left + box.width / 2 - (view.left + container.clientWidth / 2);
    }
  }, [active, firstOfActive, boxes, containerRef]);

  return (
    <div
      aria-hidden
      className="absolute top-0 pointer-events-none"
      // over the page canvas, which sits 16px in
      style={{ left: 16, width, height, zIndex: 3, mixBlendMode: 'multiply' }}
    >
      {boxes.map((box, i) => (
        <div
          key={i}
          ref={i === firstOfActive ? activeRef : undefined}
          className={`find-mark ${box.match === activeIndex ? 'find-mark-active' : ''}`}
          style={{ left: percent(box.left), top: percent(box.top), width: percent(box.width), height: percent(box.height) }}
        />
      ))}
    </div>
  );
};

export default FindMarks;
