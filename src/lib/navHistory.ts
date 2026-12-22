import type { Tab } from '@/components/layout/TabBar';
import { viewOf, type Pane, type PdfView } from './pdfViews';

export interface Place {
  tab: Tab;
  view?: PdfView; // PDF tabs only: where on the document
}

interface Step {
  pane: Pane;
  from: Place;
  to: Place;
}

const LIMIT = 50;

/**
 * Back and Forward over what each pane showed: a tab change, or a jump inside a PDF. Turning pages is not a step.
 * Each step says what it replaced and in which pane, so going back never only moves the focus.
 */
export class NavHistory {
  private past: Step[] = [];
  private future: Step[] = [];
  private current: Partial<Record<Pane, Tab>> = {};
  private listeners = new Set<() => void>();

  private readonly view: (pane: Pane, tabId: string) => PdfView | undefined;

  constructor(view: (pane: Pane, tabId: string) => PdfView | undefined) {
    this.view = view;
  }

  /** The pane now shows this tab (none: the pane is closed). */
  visit(pane: Pane, tab: Tab | undefined): void {
    const left = this.current[pane];
    this.current[pane] = tab;
    // an empty tab is replaced by what opens in it, so there is nothing to go back to
    if (!left || !tab || left.id === tab.id || left.type === 'welcome') return;
    this.push({ pane, from: { tab: left, view: this.view(pane, left.id) }, to: { tab } });
  }

  /** Call before a PDF jumps to another page. */
  jump(pane: Pane): void {
    const tab = this.current[pane];
    if (tab) this.push({ pane, from: { tab, view: this.view(pane, tab.id) }, to: { tab } });
  }

  back(): (Place & { pane: Pane }) | undefined {
    const step = this.past.pop();
    if (!step) return undefined;
    this.future.push({ ...step, to: this.seen(step.pane, step.to) });
    return this.arrive(step.pane, step.from);
  }

  forward(): (Place & { pane: Pane }) | undefined {
    const step = this.future.pop();
    if (!step) return undefined;
    this.past.push({ ...step, from: this.seen(step.pane, step.from) });
    return this.arrive(step.pane, step.to);
  }

  /** A deleted note or document cannot be shown again. */
  forget(tabId: string): void {
    const keep = (s: Step): boolean => s.from.tab.id !== tabId && s.to.tab.id !== tabId;
    this.past = this.past.filter(keep);
    this.future = this.future.filter(keep);
    for (const pane of ['primary', 'secondary'] as const) {
      if (this.current[pane]?.id === tabId) this.current[pane] = undefined;
    }
    this.notify();
  }

  canGoBack = (): boolean => this.past.length > 0;
  canGoForward = (): boolean => this.future.length > 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // The user may have turned pages or zoomed since arriving, so a place is stored as it was left
  private seen(pane: Pane, place: Place): Place {
    if (this.current[pane]?.id !== place.tab.id) return place;
    return { ...place, view: this.view(pane, place.tab.id) ?? place.view };
  }

  private arrive(pane: Pane, place: Place): Place & { pane: Pane } {
    this.current[pane] = place.tab;
    this.notify();
    return { ...place, pane };
  }

  private push(step: Step): void {
    this.past = [...this.past, step].slice(-LIMIT);
    this.future = [];
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const navHistory = new NavHistory(viewOf);
