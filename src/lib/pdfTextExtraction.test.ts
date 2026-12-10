import { describe, it, expect, vi } from 'vitest';
import {
  normalizePageText,
  extractPagesFromPdf,
  type PdfDocumentLike,
} from './pdfTextExtraction';

describe('normalizePageText', () => {
  it('joins text items on the same line and breaks on hasEOL', () => {
    const text = normalizePageText([
      { str: 'Attention', hasEOL: false },
      { str: 'is all you need', hasEOL: true },
      { str: 'Transformers', hasEOL: true },
    ]);
    expect(text).toBe('Attention is all you need\nTransformers');
  });

  it('skips marked content items without str and collapses extra spaces', () => {
    const text = normalizePageText([
      {},
      { str: '  Hello   world  ', hasEOL: false },
      { str: '  from\tPDF ', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '', hasEOL: true },
      { str: 'Next paragraph', hasEOL: false },
    ]);
    expect(text).toBe('Hello world from PDF\n\nNext paragraph');
  });

  it('returns empty string for pages with no text', () => {
    expect(normalizePageText([])).toBe('');
    expect(normalizePageText([{ str: '   ', hasEOL: true }])).toBe('');
  });
});

describe('extractPagesFromPdf', () => {
  it('extracts all pages in 1-based order and reports progress', async () => {
    const pdf: PdfDocumentLike = {
      numPages: 2,
      getPage: vi.fn(async (n: number) => ({
        getTextContent: async () => ({
          items: [{ str: `Page ${n} content`, hasEOL: true }],
        }),
      })),
    };
    const progress: Array<[number, number]> = [];
    const pages = await extractPagesFromPdf(pdf, {
      onProgress: (done, total) => progress.push([done, total]),
    });

    expect(pages).toEqual([
      { page_number: 1, text: 'Page 1 content', items_json: null },
      { page_number: 2, text: 'Page 2 content', items_json: null },
    ]);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('aborts cleanly when signal is aborted', async () => {
    const controller = new AbortController();
    const pdf: PdfDocumentLike = {
      numPages: 3,
      getPage: vi.fn(async (n: number) => {
        if (n === 2) controller.abort();
        return {
          getTextContent: async () => ({ items: [{ str: `p${n}` }] }),
        };
      }),
    };

    await expect(
      extractPagesFromPdf(pdf, { signal: controller.signal })
    ).rejects.toThrow(/abort/i);
  });
});
