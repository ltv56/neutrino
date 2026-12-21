import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tab } from '@/components/layout/TabBar';
import { NavHistory } from './navHistory';
import type { PdfView } from './pdfViews';

const tab = (id: string, type: Tab['type'] = 'document'): Tab => ({ id, title: id, type });
const at = (page: number, manualZoom = 1): PdfView => ({ page, zoomMode: 'manual', manualZoom, x: 10, y: 20 });

describe('NavHistory', () => {
  let views: Record<string, PdfView | undefined>;
  let nav: NavHistory;
  beforeEach(() => {
    views = {};
    nav = new NavHistory((pane, id) => views[`${pane}:${id}`]);
  });

  it('returns to the page and zoom before a jump, and forward to where the jump was left', () => {
    nav.visit('primary', tab('a'));
    expect(nav.canGoBack()).toBe(false);
    views['primary:a'] = at(2, 1.5);
    nav.jump('primary');
    views['primary:a'] = at(5); // jumped to 4, then turned a page

    expect(nav.back()).toMatchObject({ pane: 'primary', tab: { id: 'a' }, view: at(2, 1.5) });
    views['primary:a'] = at(2, 1.5);
    expect(nav.canGoBack()).toBe(false);
    expect(nav.forward()).toMatchObject({ tab: { id: 'a' }, view: at(5) });
    expect(nav.canGoForward()).toBe(false);
  });

  it('steps through tabs, and arriving is not a new step', () => {
    nav.visit('primary', tab('a'));
    nav.visit('primary', tab('b', 'note'));
    nav.visit('primary', tab('c'));
    expect(nav.back()?.tab.id).toBe('b');
    nav.visit('primary', tab('b', 'note')); // the pane reports what it was told to show
    expect(nav.back()?.tab.id).toBe('a');
    expect(nav.back()).toBeUndefined();
    expect(nav.forward()?.tab.id).toBe('b');
    expect(nav.forward()?.tab.id).toBe('c');
  });

  it('a new step after going back drops the forward ones', () => {
    nav.visit('primary', tab('a'));
    nav.visit('primary', tab('b'));
    nav.back();
    nav.visit('primary', tab('c'));
    expect(nav.canGoForward()).toBe(false);
    expect(nav.back()?.tab.id).toBe('a');
  });

  it('goes back in the pane that changed', () => {
    nav.visit('primary', tab('note', 'note'));
    nav.visit('secondary', tab('a'));
    views['secondary:a'] = at(2);
    nav.jump('secondary');
    expect(nav.back()).toMatchObject({ pane: 'secondary', tab: { id: 'a' }, view: at(2) });
    expect(nav.canGoBack()).toBe(false);
  });

  it('does not record leaving an empty tab, or a pane opening and closing', () => {
    nav.visit('primary', tab('empty', 'welcome'));
    nav.visit('primary', tab('a'));
    nav.visit('secondary', tab('b'));
    nav.visit('secondary', undefined);
    nav.visit('secondary', tab('c'));
    expect(nav.canGoBack()).toBe(false);
  });

  it('forgets deleted tabs', () => {
    nav.visit('primary', tab('a'));
    nav.visit('primary', tab('b'));
    nav.visit('primary', tab('c'));
    nav.visit('primary', tab('b'));
    nav.forget('b');
    nav.visit('primary', tab('a'));
    expect(nav.canGoBack()).toBe(false);
  });

  it('keeps the last 50 steps and tells its listeners', () => {
    const listener = vi.fn();
    nav.subscribe(listener);
    for (let i = 0; i < 60; i++) nav.visit('primary', tab(`t${i}`));
    expect(listener).toHaveBeenCalled();
    let steps = 0;
    while (nav.back()) steps++;
    expect(steps).toBe(50);
  });
});
