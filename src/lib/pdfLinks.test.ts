import { describe, expect, it } from 'vitest';
import { linkAt, placeOnPage, readLinks, resolveDestination, type LinkedPdf } from './pdfLinks';

const rect = [10, 20, 110, 32];
const link = (more: object) => ({ subtype: 'Link', rect, ...more });
const ref = { num: 7, gen: 0 };

describe('readLinks', () => {
  it('reads web links and links inside the document', () => {
    expect(readLinks([link({ url: 'https://arxiv.org/abs/1810.04805' }), link({ dest: 'cite.kiros' }), link({ dest: [ref, { name: 'Fit' }] })])).toEqual([
      { rect, url: 'https://arxiv.org/abs/1810.04805' },
      { rect, dest: 'cite.kiros' },
      { rect, dest: [ref, { name: 'Fit' }] },
    ]);
  });

  it('keeps only addresses a browser or mail app opens', () => {
    const urls = ['HTTP://a.vn/', 'mailto:a@b.vn', 'ftp://a.vn/', 'tel:113', 'javascript:alert(1)', 'file:///C:/x.exe', 'not a url'];
    expect(readLinks(urls.map((url) => link({ url }))).map((l) => 'url' in l && l.url)).toEqual(['HTTP://a.vn/', 'mailto:a@b.vn']);
  });

  it('skips what is not a link or leads nowhere it can follow', () => {
    expect(
      readLinks([
        { subtype: 'Ink', rect, url: 'https://a.vn/' },
        link({}),
        link({ unsafeUrl: 'other.pdf#page=2' }),
        link({ attachment: {} }),
        link({ dest: '' }),
        link({ dest: 'a', rect: [1, 2, 3] }),
        link({ dest: 'a', rect: [1, 2, NaN, 4] }),
        null,
      ])
    ).toEqual([]);
  });
});

describe('linkAt', () => {
  const wide = { rect: [0, 0, 200, 100] as const, dest: 'wide' };
  const small = { rect: [50, 40, 80, 60] as const, dest: 'small' };

  it('finds the link under a point, edges included', () => {
    expect(linkAt([small], 50, 60)).toBe(small);
    expect(linkAt([small], 81, 50)).toBeUndefined();
    expect(linkAt([], 1, 1)).toBeUndefined();
  });

  it('picks the smaller of two that overlap, in any order', () => {
    expect(linkAt([wide, small], 60, 50)).toBe(small);
    expect(linkAt([small, wide], 60, 50)).toBe(small);
    expect(linkAt([small, wide], 10, 10)).toBe(wide);
  });
});

describe('resolveDestination', () => {
  const named: Record<string, unknown[]> = { 'cite.kiros': [ref, { name: 'XYZ' }, 72, 640.5, null] };
  const pdf: LinkedPdf = {
    numPages: 16,
    getDestination: (id) => Promise.resolve(named[id] ?? null),
    getPageIndex: (r) => ((r as typeof ref).num === 7 ? Promise.resolve(10) : Promise.reject(new Error('no such page'))),
  };
  const go = (dest: string | unknown[]) => resolveDestination(pdf, dest);

  it('follows a name to its page and place', async () => {
    expect(await go('cite.kiros')).toEqual({ page: 11, left: 72, top: 640.5 });
  });

  it('reads every way to name a place', async () => {
    expect(await go([2, { name: 'XYZ' }, null, null, 0])).toEqual({ page: 3, left: null, top: null });
    expect(await go([2, { name: 'FitH' }, 500])).toEqual({ page: 3, left: null, top: 500 });
    expect(await go([2, { name: 'FitBH' }, 0])).toEqual({ page: 3, left: null, top: 0 });
    expect(await go([2, { name: 'FitV' }, 40])).toEqual({ page: 3, left: 40, top: null });
    expect(await go([2, { name: 'FitR' }, 10, 20, 30, 400])).toEqual({ page: 3, left: 10, top: 400 });
    expect(await go([ref, { name: 'Fit' }])).toEqual({ page: 11, left: null, top: null });
  });

  it('gives nothing for a broken link', async () => {
    expect(await go('gone')).toBeNull();
    expect(await go([])).toBeNull();
    expect(await go([{ num: 99, gen: 0 }, { name: 'Fit' }])).toBeNull();
    expect(await go([16, { name: 'Fit' }])).toBeNull();
    expect(await go([-1, { name: 'Fit' }])).toBeNull();
    expect(await go([1.5, { name: 'Fit' }])).toBeNull();
    expect(await go([null, { name: 'Fit' }])).toBeNull();
    expect(await resolveDestination({ ...pdf, getDestination: () => Promise.reject(new Error('bad file')) }, 'x')).toBeNull();
  });

  it('goes to the page when the place is unreadable', async () => {
    expect(await go([2])).toEqual({ page: 3, left: null, top: null });
    expect(await go([2, { name: 'XYZ' }, 'a', NaN])).toEqual({ page: 3, left: null, top: null });
  });
});

describe('placeOnPage', () => {
  // a 600 x 800 page: y is flipped, as pdf.js does
  const viewport = {
    width: 600,
    height: 800,
    viewBox: [0, 0, 600, 800],
    convertToViewportPoint: (x: number, y: number) => [x, 800 - y],
  };

  it('turns a destination into a point and a mark on the page', () => {
    expect(placeOnPage(viewport, { page: 3, left: 72, top: 700 })).toEqual({
      page: 3,
      x: 72,
      y: 100,
      mark: { left: 72, width: 220 },
    });
  });

  it('keeps the mark on the page', () => {
    expect(placeOnPage(viewport, { page: 3, left: 500, top: 700 }).mark).toEqual({ left: 500, width: 100 });
    expect(placeOnPage(viewport, { page: 3, left: 5000, top: -90 })).toEqual({ page: 3, x: 600, y: 800, mark: null });
  });

  it('marks the whole row without a left edge, and nothing without a height', () => {
    expect(placeOnPage(viewport, { page: 3, left: null, top: 700 })).toEqual({ page: 3, x: 0, y: 100, mark: { left: 0, width: 600 } });
    expect(placeOnPage(viewport, { page: 3, left: null, top: null })).toEqual({ page: 3, x: 0, y: 0, mark: null });
  });
});
