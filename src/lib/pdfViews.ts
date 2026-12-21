export type Pane = 'primary' | 'secondary';

/** What a PDF viewer shows. x and y: the page point at the middle of the viewer, in page units. */
export interface PdfView {
  page: number;
  zoomMode: 'fit-page' | 'fit-width' | 'manual';
  manualZoom: number;
  x: number;
  y: number;
}

export interface ViewHandle {
  capture: () => PdfView | undefined; // none while the document loads
  restore: (view: PdfView) => boolean; // false while the document loads
}

// One document can be open in both panes under the same tab id
const keyOf = (pane: Pane, tabId: string): string => `${pane}:${tabId}`;
const mounted = new Map<string, ViewHandle>();
const left = new Map<string, PdfView>(); // where a viewer was when its tab was hidden
const waiting = new Map<string, PdfView>(); // for a viewer that has not loaded yet

export function mountView(pane: Pane, tabId: string, handle: ViewHandle): () => void {
  const key = keyOf(pane, tabId);
  mounted.set(key, handle);
  return () => {
    const view = handle.capture();
    if (view) left.set(key, view);
    if (mounted.get(key) === handle) mounted.delete(key);
  };
}

export function viewOf(pane: Pane, tabId: string): PdfView | undefined {
  const key = keyOf(pane, tabId);
  return mounted.get(key)?.capture() ?? left.get(key);
}

/** Moves the viewer now, or as soon as it has loaded. */
export function restoreView(pane: Pane, tabId: string, view: PdfView): void {
  const key = keyOf(pane, tabId);
  if (!mounted.get(key)?.restore(view)) waiting.set(key, view);
}

export function takeWaitingView(pane: Pane, tabId: string): PdfView | undefined {
  const key = keyOf(pane, tabId);
  const view = waiting.get(key);
  waiting.delete(key);
  return view;
}
