import type { Highlight } from '@/types';
import { anchorRects } from './highlightGeometry';

/** One mark on the ruler, which stands for the whole document from 0 to 1. */
export interface RulerTick {
  at: number;
  /** More than one when they are too close to press apart. */
  highlights: Highlight[];
}

interface RulerSize {
  pages: number;
  /** Of the page on screen, at scale 1. Taken for every page: another size only moves a tick within its own page. */
  pageHeight: number;
  /** In pixels. */
  length: number;
}

/** A tick is at most this wide, so two of them never overlap. */
export const TICK_SPACE = 10;
const LABEL_LENGTH = 60;

const placeOnRuler = (h: Highlight, { pages, pageHeight }: RulerSize): number => {
  const y = anchorRects(h.position_data)[0]?.y ?? 0;
  return (h.page_number - 1 + Math.min(Math.max(y / pageHeight, 0), 1)) / pages;
};

export function rulerTicks(highlights: Highlight[], size: RulerSize): RulerTick[] {
  if (size.pages <= 0 || size.pageHeight <= 0 || size.length <= 0) return [];
  const placed = highlights
    .filter((h) => h.page_number >= 1 && h.page_number <= size.pages)
    .map((highlight) => ({ highlight, at: placeOnRuler(highlight, size) }))
    .sort((a, b) => a.at - b.at);

  const ticks: RulerTick[] = [];
  for (const { highlight, at } of placed) {
    const last = ticks.at(-1);
    if (last && (at - last.at) * size.length < TICK_SPACE) last.highlights.push(highlight);
    else ticks.push({ at, highlights: [highlight] });
  }
  return ticks;
}

export function tickLabel({ highlights }: RulerTick): string {
  const [first] = highlights;
  const last = highlights[highlights.length - 1];
  const pages = first.page_number === last.page_number ? `${first.page_number}` : `${first.page_number}–${last.page_number}`;
  if (highlights.length > 1) return `${highlights.length} highlights · p. ${pages}`;
  const text = (first.content || first.note || '').replace(/\s+/g, ' ').trim();
  if (!text) return `p. ${pages}`;
  return `p. ${pages} · ${text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH - 1).trimEnd()}…` : text}`;
}

/** Pressing a shared tick again goes to the next highlight in it. */
export const nextInTick = ({ highlights }: RulerTick, lastId: string | null): Highlight =>
  highlights[(highlights.findIndex((h) => h.id === lastId) + 1) % highlights.length];
