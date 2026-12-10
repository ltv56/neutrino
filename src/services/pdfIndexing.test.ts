import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PdfDocumentLike } from '@/lib/pdfTextExtraction';

const { getPageMock, savePagesMock } = vi.hoisted(() => ({
  getPageMock: vi.fn(),
  savePagesMock: vi.fn(),
}));

vi.mock('./documentPages', () => ({
  documentPageService: {
    getPage: getPageMock,
    savePages: savePagesMock,
  },
}));

vi.mock('./pdf', () => ({
  pdfService: {
    getServerPort: vi.fn(),
  },
}));

import { indexDocumentPages } from './pdfIndexing';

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

  it('returns false without throwing when extraction fails', async () => {
    getPageMock.mockRejectedValue(new Error('db unavailable'));
    const indexed = await indexDocumentPages('doc-3');
    expect(indexed).toBe(false);
  });
});
