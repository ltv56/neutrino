import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { IndexedPdf } from './pdfIndexing';

const { getPageMock, savePagesMock, listMock, setTitleMock, saveReferencesMock, loadCitationsMock, openMock } = vi.hoisted(() => ({
  getPageMock: vi.fn(),
  savePagesMock: vi.fn(),
  listMock: vi.fn(),
  setTitleMock: vi.fn(),
  saveReferencesMock: vi.fn(),
  loadCitationsMock: vi.fn(),
  openMock: vi.fn(),
}));

vi.mock('./documentPages', () => ({
  documentPageService: {
    getPage: getPageMock,
    savePages: savePagesMock,
  },
}));

vi.mock('./papers', () => ({
  paperService: { list: listMock, setTitle: setTitleMock, saveReferences: saveReferencesMock },
}));

vi.mock('./citations', () => ({ loadCitations: loadCitationsMock }));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: 'set' },
  getDocument: openMock,
}));

vi.mock('./pdf', () => ({
  pdfService: {
    getFileUrl: vi.fn(),
  },
}));

import { indexDocumentPages, readMissingPaperFacts } from './pdfIndexing';

const outline = { getDestination: async () => null, getPageIndex: async () => 0 };
const noLinks = { getAnnotations: async () => [] };

const titled = (title: string) => ({
  ...outline,
  numPages: 1,
  getPage: vi.fn(async () => ({
    ...noLinks,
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
    const pdf: IndexedPdf = {
      ...outline,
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

    const pdf: IndexedPdf = {
      ...outline,
      numPages: 2,
      getPage: vi.fn(async (n: number) => ({
        ...noLinks,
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

  it('stores the references with what they are known by, and tells the open papers', async () => {
    getPageMock.mockResolvedValue(null);
    savePagesMock.mockResolvedValue(undefined);
    loadCitationsMock.mockResolvedValue({ references: [{ text: '[1] Lee A. 2016. A title of some length. Nature 5:10.' }], citations: [] });
    const heard = vi.fn();
    vi.stubGlobal('window', new EventTarget());
    window.addEventListener('references-updated', heard);
    await indexDocumentPages('doc-5', titled('Attention Is All You Need'));
    vi.unstubAllGlobals();
    expect(saveReferencesMock).toHaveBeenCalledWith('doc-5', [
      { text: '[1] Lee A. 2016. A title of some length. Nature 5:10.', keys: ['title:lee:atitleofsomelength', 'place:lee:2016:5:10'] },
    ]);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('returns false without throwing when extraction fails', async () => {
    getPageMock.mockRejectedValue(new Error('db unavailable'));
    const indexed = await indexDocumentPages('doc-3');
    expect(indexed).toBe(false);
  });
});

describe('readMissingPaperFacts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTitleMock.mockResolvedValue(undefined);
    loadCitationsMock.mockResolvedValue({ references: [], citations: [] });
    getPageMock.mockResolvedValue({ page_number: 1, text: 'cached', items_json: null });
  });

  it('makes a paper that came with an import searchable', async () => {
    listMock.mockResolvedValue([{ id: 'restored', paper_title: null, reference_count: null }]);
    getPageMock.mockResolvedValue(null);
    openMock.mockReturnValueOnce({ promise: Promise.resolve(titled('Deep Contextualized Word Representations')) });
    await readMissingPaperFacts();
    expect(savePagesMock.mock.calls.map(([id]) => id)).toEqual(['restored']);
    expect(setTitleMock.mock.calls).toEqual([['restored', 'Deep Contextualized Word Representations']]);
    expect(openMock).toHaveBeenCalledTimes(1);
  });

  it('reads only papers never read, and one bad file does not stop the rest', async () => {
    listMock.mockResolvedValue([
      { id: 'known', paper_title: 'Known', reference_count: 12 },
      { id: 'no-title', paper_title: '', reference_count: 0 },
      { id: 'broken', paper_title: null, reference_count: null },
      { id: 'old', paper_title: null, reference_count: null },
    ]);
    const pdf = titled('Deep Contextualized Word Representations');
    openMock.mockReturnValueOnce({ promise: Promise.reject(new Error('bad file')) }).mockReturnValueOnce({ promise: Promise.resolve(pdf) });

    await readMissingPaperFacts();
    expect(openMock).toHaveBeenCalledTimes(2);
    expect(setTitleMock.mock.calls).toEqual([['old', 'Deep Contextualized Word Representations']]);
    expect(saveReferencesMock.mock.calls).toEqual([['old', []]]);
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('reads only what is missing of a paper', async () => {
    listMock.mockResolvedValue([{ id: 'titled', paper_title: 'Known', reference_count: null }]);
    openMock.mockReturnValueOnce({ promise: Promise.resolve(titled('Another')) });
    await readMissingPaperFacts();
    expect(setTitleMock).not.toHaveBeenCalled();
    expect(saveReferencesMock).toHaveBeenCalledWith('titled', []);
  });

  it('does not throw when the list cannot be read', async () => {
    listMock.mockRejectedValue(new Error('db unavailable'));
    await expect(readMissingPaperFacts()).resolves.toBeUndefined();
  });
});
