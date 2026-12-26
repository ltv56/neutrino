export const PANEL_TABS = ['highlights', 'note', 'links'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export interface PanelState {
  isOpen: boolean;
  tab: PanelTab;
  width: number;
  /** The highlights above the note, instead of one of them. */
  isStacked: boolean;
}

export const PANEL_MIN_WIDTH = 260;
export const PANEL_MAX_WIDTH = 480;
/** Left for the page, or the panel goes under it. */
export const PAGE_MIN_WIDTH = 360;
const START: PanelState = { isOpen: false, tab: 'highlights', width: 340, isStacked: false };

/** The panel as it was left, from what was saved. */
export function readPanel(saved: string | null): PanelState {
  let left: Partial<Record<keyof PanelState, unknown>> | null = null;
  try {
    left = JSON.parse(saved ?? 'null');
  } catch {
    // starts over
  }
  const width = left?.width;
  return {
    isOpen: left?.isOpen === true,
    tab: PANEL_TABS.find((tab) => tab === left?.tab) ?? START.tab,
    width: typeof width === 'number' ? Math.min(Math.max(width, PANEL_MIN_WIDTH), PANEL_MAX_WIDTH) : START.width,
    isStacked: left?.isStacked === true,
  };
}

/** Beside the page, or under it in a narrow pane, so that it never covers the text. Null before the pane is measured. */
export function panelPlace(paneWidth: number): 'side' | 'dock' | null {
  if (paneWidth <= 0) return null;
  return paneWidth >= PAGE_MIN_WIDTH + PANEL_MIN_WIDTH ? 'side' : 'dock';
}

/** What the panel has on screen. Under the page there is room for one part only. */
export function shownParts({ tab, isStacked }: Pick<PanelState, 'tab' | 'isStacked'>, place: 'side' | 'dock' | null): Record<PanelTab, boolean> {
  const both = isStacked && tab !== 'links' && place !== 'dock';
  return { highlights: both || tab === 'highlights', note: both || tab === 'note', links: tab === 'links' };
}
