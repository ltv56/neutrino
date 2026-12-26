import React, { useMemo, useRef } from 'react';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { highlightAccent } from '@/lib/highlightAccent';
import { nextInTick, rulerTicks, tickLabel, type RulerTick } from '@/lib/highlightRuler';
import { moveMenuFocus } from '@/lib/menuKeys';
import type { Highlight } from '@/types';

interface HighlightRulerProps {
  /** Of the whole document, already filtered. */
  highlights: Highlight[];
  fadedIds: ReadonlySet<string>;
  pages: number;
  currentPage: number;
  /** At scale 1. */
  pageHeight: number;
  viewerWidth: number;
  /** Lies over the empty strip under a fitted page, so the page does not move when the first highlight is made. */
  isOverlay: boolean;
  onPick: (highlight: Highlight) => void;
}

export const RULER_HEIGHT = 16;
const SIDE_MARGIN = 16;
const BAND = 3;
const MAX_BANDS = 3;
const MIN_PAGE_MARK = 6;

const percent = (fraction: number): string => `${fraction * 100}%`;

const bands = ({ highlights }: RulerTick): string[] => [...new Set(highlights.map(highlightAccent))].slice(0, MAX_BANDS);

/** Where the highlights of the whole document are. The scrollbar cannot show it: it only spans the page on screen. */
const HighlightRuler: React.FC<HighlightRulerProps> = ({
  highlights,
  fadedIds,
  pages,
  currentPage,
  pageHeight,
  viewerWidth,
  isOverlay,
  onPick,
}) => {
  const length = viewerWidth - SIDE_MARGIN * 2;
  const ticks = useMemo(() => rulerTicks(highlights, { pages, pageHeight, length }), [highlights, pages, pageHeight, length]);
  const lastIdRef = useRef<string | null>(null);

  const pick = (tick: RulerTick): void => {
    const next = nextInTick(tick, lastIdRef.current);
    lastIdRef.current = next.id;
    onPick(next);
  };

  return (
    <div
      role="group"
      aria-label="Highlights in this document"
      onKeyDown={(e) => moveMenuFocus(e, 'button', 'row')}
      className="relative shrink-0"
      style={{ height: RULER_HEIGHT, margin: `${isOverlay ? -RULER_HEIGHT : 0}px ${SIDE_MARGIN}px 0`, zIndex: 4 }}
    >
      <div aria-hidden className="absolute inset-x-0 top-[7px] h-0.5 rounded-full" style={{ backgroundColor: 'var(--border)' }} />
      <div
        aria-hidden
        className="absolute top-1 h-2 rounded-full opacity-50"
        style={{
          left: `min(${percent((currentPage - 1) / pages)}, 100% - ${MIN_PAGE_MARK}px)`,
          width: `max(${percent(1 / pages)}, ${MIN_PAGE_MARK}px)`,
          backgroundColor: 'var(--fg-tertiary)',
        }}
      />
      {ticks.map((tick, i) => {
        const colors = bands(tick);
        const label = tickLabel(tick);
        const isFaded = tick.highlights.every((h) => fadedIds.has(h.id));
        return (
          <button
            key={tick.highlights[0].id}
            type="button"
            // one stop for Tab, then the arrow keys
            tabIndex={i === 0 ? 0 : -1}
            aria-label={label}
            data-tooltip={label}
            // a click must not take the arrow keys away from the page
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(tick)}
            className={`group absolute top-0 h-full -translate-x-1/2 flex items-center justify-center rounded-sm cursor-pointer ${FOCUS_RING_CLASS}`}
            style={{ left: percent(tick.at), minWidth: 9, opacity: isFaded ? 0.4 : 1 }}
          >
            <span className="flex h-2.5 overflow-hidden rounded-[1.5px] transition-transform duration-150 ease-out group-hover:scale-y-150 motion-reduce:transition-none">
              {colors.map((color) => (
                <span key={color} style={{ width: BAND, backgroundColor: color }} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export default HighlightRuler;
