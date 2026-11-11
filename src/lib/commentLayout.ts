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
export function layoutCards(
  cards: CardInput[],
  gap: number,
  activeId?: string,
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

  return sorted.map((card, i) => ({ id: card.id, top: tops[i] }));
}
