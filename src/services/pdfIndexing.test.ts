import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PdfDocumentLike } from '@/lib/pdfTextExtraction';

const { getPageMock, savePagesMock, listMock, setTitleMock, openMock } = vi.hoisted(() => ({
  getPageMock: vi.fn(),
  savePagesMock: vi.fn(),
  listMock: vi.fn(),
  setTitleMock: vi.fn(),
  openMock: vi.fn(),
}));

vi.mock('./documentPages', () => ({
  documentPageService: {
    getPage: getPageMock,
    savePages: savePagesMock,
  },
}));

vi.mock('./papers', () => ({
  paperService: { list: listMock, setTitle: setTitleMock },
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: 'set' },
  getDocument: openMock,
}));

vi.mock('./pdf', () => ({
  pdfService: {
    getServerPort: vi.fn(),
  },
}));

import { indexDocumentPages, readMissingPaperTitles } from './pdfIndexing';

const titled = (title: string) => ({
  numPages: 1,
  getPage: vi.fn(async () => ({
    getTextContent: async () => ({
      items: [
        { str: title, transform: [18, 0, 0, 18, 50, 700], width: 200, height: 18, hasEOL: true },
        { str: 'Ann Lee and Bo Chen wrote this text', transform: [10, 0, 0, 10, 50, 670], width: 80, height: 10, hasEOL: true },
      ],
    }),
  })),
  getMetadata: async () => ({ info: { Title: 'untitled.dvi' } }),
  destroy: vi.fn(async () => {}),
});

describe('indexDocumentPages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips extraction when page 1 is already indexed', async () => {
    getPageMock.mockResolvedValue({ page_number: 1, text: 'cached', items_json: null });
    const pdf: PdfDocumentLike = {
      numPages: 2,
      getPage: vi.fn(),
    };

    const indexed = await indexDocumentPages('doc-1', pdf);
    expect(indexed).toBe(false);
    expect(pdf.getPage).not.toHaveBeenCalled();
    expect(savePagesMock).not.toHaveBeenCalled();
  });

  it('extracts and saves pages from an already-loaded PDF and deduplicates concurrent calls', async () => {
    getPageMock.mockResolvedValue(null);
    savePagesMock.mockResolvedValue(undefined);

    const pdf: PdfDocumentLike = {
      numPages: 2,
      getPage: vi.fn(async (n: number) => ({
        getTextContent: async () => ({ items: [{ str: `Page ${n}` }] }),
      })),
    };

    const [a, b] = await Promise.all([
      indexDocumentPages('doc-2', pdf),
      indexDocumentPages('doc-2', pdf),
    ]);

    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(savePagesMock).toHaveBeenCalledTimes(1);
    expect(savePagesMock).toHaveBeenCalledWith('doc-2', [
      { page_number: 1, text: 'Page 1', items_json: null },
      { page_number: 2, text: 'Page 2', items_json: null },
    ]);
  });

  it('stores the title printed on the paper, and the pages even when that fails', async () => {
    getPageMock.mockResolvedValue(null);
    savePagesMock.mockResolvedValue(undefined);
    setTitleMock.mockRejectedValueOnce(new Error('db busy'));
    expect(await indexDocumentPages('doc-4', titled('Attention Is All You Need'))).toBe(true);
    expect(setTitleMock).toHaveBeenCalledWith('doc-4', 'Attention Is All You Need');
  });

  it('returns false without throwing when extraction fails', async () => {
    getPageMock.mockRejectedValue(new Error('db unavailable'));
    const indexed = await indexDocumentPages('doc-3');
    expect(indexed).toBe(false);
  });
});

describe('readMissingPaperTitles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTitleMock.mockResolvedValue(undefined);
  });

  it('reads only papers never read, and one bad file does not stop the rest', async () => {
    listMock.mockResolvedValue([
      { id: 'known', paper_title: 'Known' },
      { id: 'no-title', paper_title: '' },
      { id: 'broken', paper_title: null },
      { id: 'old', paper_title: null },
    ]);
    const pdf = titled('Deep Contextualized Word Representations');
    openMock.mockReturnValueOnce({ promise: Promise.reject(new Error('bad file')) }).mockReturnValueOnce({ promise: Promise.resolve(pdf) });

    await readMissingPaperTitles();
    expect(openMock).toHaveBeenCalledTimes(2);
    expect(setTitleMock.mock.calls).toEqual([['old', 'Deep Contextualized Word Representations']]);
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('does not throw when the list cannot be read', async () => {
    listMock.mockRejectedValue(new Error('db unavailable'));
    await expect(readMissingPaperTitles()).resolves.toBeUndefined();
  });
});
