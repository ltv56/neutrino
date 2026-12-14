import { describe, expect, it } from 'vitest';
import { createDocumentTab, requestPage } from './tabs';

describe('createDocumentTab', () => {
  // an unset page lets the viewer restore the saved one
  it('leaves the page unset unless one is asked for', () => {
    expect(createDocumentTab('d1', 'Paper').openAt).toBeUndefined();
    expect(createDocumentTab('d1', 'Paper', 4).openAt).toEqual({ page: 4 });
  });
});

describe('requestPage', () => {
  const tabs = [createDocumentTab('d1', 'Paper', 4), createDocumentTab('d2', 'Other')];

  it('gives a hidden tab a new request, even for the page it was opened on', () => {
    const next = requestPage(tabs, 'doc-d1', 'doc-d2', 4);
    expect(next[0].openAt).toEqual({ page: 4 });
    expect(next[0].openAt).not.toBe(tabs[0].openAt);
    expect(next[1]).toBe(tabs[1]);
  });

  it('leaves the shown tab alone, and ignores a link without a page', () => {
    expect(requestPage(tabs, 'doc-d1', 'doc-d1', 9)).toBe(tabs);
    expect(requestPage(tabs, 'doc-d1', 'doc-d2')).toBe(tabs);
  });
});
