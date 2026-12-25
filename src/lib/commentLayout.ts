import { COMMENT_COLUMN_MAX_WIDTH, COMMENT_COLUMN_WIDTH } from '@/constants/comments';
import { bounds, type Rect } from './highlightGeometry';

export interface CardInput {
  id: string;
  anchorY: number;
  height: number;
}

export interface CardPlacement {
  id: string;
  top: number;
}

// Active card keeps its anchor, others shift away so nothing overlaps.
// If the stack would start above minTop, the whole stack moves down (the active card then leaves its anchor).
export function layoutCards(
  cards: CardInput[],
  gap: number,
  activeId?: string,
  minTop = -Infinity,
): CardPlacement[] {
  const sorted = [...cards].sort((a, b) => a.anchorY - b.anchorY);
  const tops: number[] = new Array(sorted.length);
  const activeIdx = sorted.findIndex((card) => card.id === activeId);
  const pivot = activeIdx === -1 ? 0 : activeIdx;

  let cursor = -Infinity;
  for (let i = pivot; i < sorted.length; i++) {
    tops[i] = Math.max(sorted[i].anchorY, cursor);
    cursor = tops[i] + sorted[i].height + gap;
  }

  let limit = pivot < sorted.length ? tops[pivot] : Infinity;
  for (let i = pivot - 1; i >= 0; i--) {
    tops[i] = Math.min(sorted[i].anchorY, limit - gap - sorted[i].height);
    limit = tops[i];
  }

  const shift = sorted.length > 0 ? Math.max(0, minTop - tops[0]) : 0;
  return sorted.map((card, i) => ({ id: card.id, top: tops[i] + shift }));
}

// Cards stacked from the top in page order, for a page that fits the viewer: no empty column above the first comment.
export function packCards(cards: CardInput[], gap: number, top = 0): CardPlacement[] {
  let cursor = top;
  return [...cards]
    .sort((a, b) => a.anchorY - b.anchorY)
    .map((card) => {
      const placed = { id: card.id, top: cursor };
      cursor += card.height + gap;
      return placed;
    });
}

// For a page that fits the viewer: a card just asked for, level with its place, or first when the column has other cards.
export function layoutWithLead(lead: CardInput, cards: CardInput[], gap: number, pageHeight: number): CardPlacement[] {
  if (cards.length === 0) return [{ id: lead.id, top: Math.max(0, Math.min(lead.anchorY, pageHeight - lead.height)) }];
  return [{ id: lead.id, top: 0 }, ...packCards(cards, gap, lead.height + gap)];
}

export interface FloatInput {
  rects: Rect[];
  pageWidth: number;
  pageHeight: number;
  cardWidth: number;
  minCardWidth: number;
  cardHeight: number;
  inset: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(v, max));

// Floating card (narrow viewer) must never cover its own passage:
// beside it on the roomier side (narrowed down to minCardWidth if needed), else under it, else above it.
export function floatCardPlacement({
  rects,
  pageWidth,
  pageHeight,
  cardWidth,
  minCardWidth,
  cardHeight,
  inset,
}: FloatInput): { left: number; top: number; width: number } {
  const box = bounds(rects);
  const spaceLeft = box.x;
  const spaceRight = pageWidth - (box.x + box.width);
  const room = Math.max(spaceLeft, spaceRight) - inset * 2;
  if (room >= minCardWidth) {
    const width = Math.min(cardWidth, room);
    return {
      left: spaceRight >= spaceLeft ? pageWidth - width - inset : inset,
      top: clamp(box.y, 0, pageHeight - cardHeight),
      width,
    };
  }
  const below = box.y + box.height + inset;
  return {
    left: clamp(rects[0].x, inset, pageWidth - cardWidth - inset),
    top: below + cardHeight <= pageHeight ? below : Math.max(0, box.y - inset - cardHeight),
    width: cardWidth,
  };
}

const COLUMN_EDGE = 20;

/** A centred page has room for the column on its right; else the page and the narrowest column are centred together. */
export const isPageCentred = (containerWidth: number, pageWidth: number): boolean =>
  (containerWidth - pageWidth) / 2 >= COMMENT_COLUMN_WIDTH + 16;

/** The cards take the room right of the page, which does not move for them. */
export function columnWidth(containerWidth: number, pageWidth: number): number {
  const side = (containerWidth - pageWidth) / 2;
  const room = isPageCentred(containerWidth, pageWidth) ? side - 4 : side + COMMENT_COLUMN_WIDTH / 2;
  return Math.min(COMMENT_COLUMN_MAX_WIDTH, Math.max(COMMENT_COLUMN_WIDTH, Math.floor(room - COLUMN_EDGE)));
}
