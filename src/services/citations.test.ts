import { describe, expect, it, vi } from 'vitest';
import { readPages, type CitingPdf } from './citations';

const text = { str: 'Seen in [3].', transform: [10, 0, 0, 10, 50, 700], width: 60, height: 10, hasEOL: true };
const link = (dest: unknown) => ({ subtype: 'Link', rect: [90, 698, 95, 710], dest });

function pdfOf(annotations: object[], destinations: Record<string, unknown[]> = {}): CitingPdf {
  return {
    numPages: 2,
    getPage: async () => ({ getTextContent: async () => ({ items: [text] }), getAnnotations: async () => annotations }),
    getDestination: vi.fn(async (id: string) => destinations[id] ?? null),
    getPageIndex: async ({ num }) => num,
  };
}

describe('readPages', () => {
  it('reads the text and where links lead, asking once for each name', async () => {
    const pdf = pdfOf([link('cite.lee'), link('cite.lee')], { 'cite.lee': [{ num: 1, gen: 0 }, { name: 'XYZ' }, 50, 640] });
    const pages = await readPages(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0].items).toEqual([{ text: 'Seen in [3].', x: 50, y: 700, width: 60, height: 10, endsLine: true }]);
    expect(pages[0].links[0]).toEqual({ rect: [90, 698, 95, 710], name: 'cite.lee', spot: { page: 2, x: 50, y: 640 } });
    expect(pdf.getDestination).toHaveBeenCalledTimes(1);
  });

  it('knows only the page when the target is the whole page', async () => {
    const pages = await readPages(pdfOf([link([1, { name: 'FitR' }, 0, 0, 612, 792]), link([1, { name: 'Fit' }])]));
    expect(pages[0].links.map((l) => l.spot)).toEqual([
      { page: 2, x: null, y: null },
      { page: 2, x: null, y: null },
    ]);
  });

  it('leaves out web links and broken ones', async () => {
    const pages = await readPages(pdfOf([{ subtype: 'Link', rect: [1, 2, 3, 4], url: 'https://a.vn/' }, link('gone'), link([9, { name: 'Fit' }])]));
    expect(pages[0].links).toEqual([]);
  });
});
