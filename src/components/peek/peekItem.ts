export interface PeekContent {
  detail?: string;
  /** Fills the card and scrolls by itself. */
  element: HTMLElement;
  /** The part whose height the card may shrink to; without it the card keeps its full size. */
  body?: HTMLElement;
  onMounted?: () => void;
  destroy?: () => void;
}

export interface PeekItem {
  title: string;
  /** The slow part, so the title can change at once. */
  draw: () => Promise<PeekContent>;
}

/** Shown to the reader as it is; anything else that is thrown is a fault. */
export class PeekMessage extends Error {}
