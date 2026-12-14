import { describe, expect, it, vi } from 'vitest';
import { isPageVisible, setVisiblePage, subscribePage } from './visiblePages';

describe('visiblePages', () => {
  it('notifies only the pages whose visibility changed', () => {
    const p3 = vi.fn();
    const p5 = vi.fn();
    const off3 = subscribePage('d', 3, p3);
    const off5 = subscribePage('d', 5, p5);

    setVisiblePage('a', { documentId: 'd', page: 3 });
    setVisiblePage('a', { documentId: 'd', page: 3 });
    expect(p3.mock.calls).toEqual([[true]]);
    expect(p5).not.toHaveBeenCalled();

    setVisiblePage('a', { documentId: 'd', page: 5 });
    expect(p3.mock.calls).toEqual([[true], [false]]);
    expect(p5.mock.calls).toEqual([[true]]);
    off3();
    off5();
    setVisiblePage('a', null);
  });

  it('stays visible while another pane still shows the page', () => {
    const cb = vi.fn();
    setVisiblePage('a', { documentId: 'd', page: 1 });
    setVisiblePage('b', { documentId: 'd', page: 1 });
    const off = subscribePage('d', 1, cb);
    setVisiblePage('a', null);
    expect(cb).not.toHaveBeenCalled();
    expect(isPageVisible('d', 1)).toBe(true);
    setVisiblePage('b', null);
    expect(cb.mock.calls).toEqual([[false]]);
    off();
  });
});
