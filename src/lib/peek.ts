interface Key {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** Space, or Ctrl+Space where Space is text. Null leaves the key to whatever else listens; `ignore` eats it. */
export function peekKey(e: Key, isOpen: boolean, isTyping = false): 'open' | 'close' | 'ignore' | null {
  if (e.altKey || e.shiftKey || e.metaKey) return null;
  if (e.key === 'Escape' && !e.ctrlKey) return isOpen ? 'close' : null;
  if (e.key !== ' ' || e.ctrlKey !== isTyping) return null;
  if (e.repeat) return 'ignore';
  return isOpen ? 'close' : 'open';
}

export function peekPage(readingProgress: number, numPages: number): number {
  return readingProgress >= 1 && readingProgress <= numPages ? readingProgress : 1;
}

export type PeekSize = 'small' | 'medium' | 'large';

const SIZES: Record<PeekSize, { width: number; height: number }> = {
  small: { width: 340, height: 280 },
  medium: { width: 430, height: 430 },
  large: { width: 540, height: 560 },
};

/** Full size from a 720px tall window up, smaller below, smallest at 600px. */
export function peekSize(size: PeekSize, windowHeight: number): { width: number; height: number } {
  const grow = Math.max(0, Math.min((windowHeight - 600) / 120, 1));
  const { width, height } = SIZES[size];
  return { width: Math.round(width * (0.82 + 0.18 * grow)), height: Math.round(height * (0.74 + 0.26 * grow)) };
}

const GAP = 10;
const MARGIN = 8;
const LIFT = 6; // puts the header level with the row
const MIN_WIDTH = 260;
const ROW_START = 200; // of a row too wide to sit beside: its title stays in sight

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const MIN_PANEL = 360;

/** Moves a centered panel to the left, and narrows it if needed, so the card fits on its right. */
export function placeBesidePanel(
  panel: { width: number; top: number },
  size: { width: number; height: number },
  view: { width: number; height: number }
): { panel: { left: number; width: number }; card: { left: number; top: number; width: number; height: number } } {
  const free = view.width - 2 * MARGIN - GAP;
  const width = Math.min(size.width, free - MIN_PANEL);
  const panelWidth = Math.min(panel.width, free - width);
  const left = Math.round((view.width - panelWidth - GAP - width) / 2);
  return {
    panel: { left, width: panelWidth },
    card: {
      left: left + panelWidth + GAP,
      top: panel.top,
      width,
      height: Math.min(size.height, view.height - panel.top - MARGIN),
    },
  };
}

const LINK_GAP = 6;

/** Under the link, or above it when `size` does not fit there. A shorter `height` stays on the same side. */
export function placeAtLink(
  link: Edges,
  size: { width: number; height: number },
  view: { width: number; height: number; top: number },
  height = size.height
): { left: number; top: number; width: number; height: number } {
  const below = view.height - MARGIN - (link.bottom + LINK_GAP);
  const above = link.top - LINK_GAP - (view.top + MARGIN);
  const isBelow = below >= size.height || below >= above;
  const shown = Math.min(height, isBelow ? below : above);
  return {
    left: Math.max(MARGIN, Math.min(link.left, view.width - size.width - MARGIN)),
    top: isBelow ? link.bottom + LINK_GAP : link.top - LINK_GAP - shown,
    width: size.width,
    height: shown,
  };
}

/** To the right of the row it belongs to, or over its end when that leaves no room. `view.top` is the height of the title bar. */
export function placePeek(
  row: Edges,
  size: { width: number; height: number },
  view: { width: number; height: number; top: number }
): { left: number; top: number; width: number; height: number } {
  const beside = row.right + GAP;
  const room = view.width - MARGIN - beside;
  const overRow = view.width - MARGIN - (row.left + ROW_START);
  const width = Math.min(size.width, room >= MIN_WIDTH ? room : Math.max(MIN_WIDTH, overRow));
  const height = Math.min(size.height, view.height - view.top - 2 * MARGIN);
  return {
    left: Math.max(MARGIN, Math.min(beside, view.width - width - MARGIN)),
    top: Math.max(view.top + MARGIN, Math.min(row.top - LIFT, view.height - height - MARGIN)),
    width,
    height,
  };
}
