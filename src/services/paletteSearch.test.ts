import { beforeEach, describe, expect, it, vi } from 'vitest';

const { documents, pages, notes, sessions } = vi.hoisted(() => ({
  documents: vi.fn(),
  pages: vi.fn(),
  notes: vi.fn(),
  sessions: vi.fn(),
}));
vi.mock('./documents', () => ({ documentService: { searchWithContext: documents } }));
vi.mock('./documentPages', () => ({ documentPageService: { search: pages } }));
vi.mock('./notes', () => ({ noteService: { search: notes } }));
vi.mock('./sessions', () => ({ sessionService: { getAll: sessions } }));

import { searchPalette } from './paletteSearch';

describe('searchPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documents.mockResolvedValue([{ id: 'd' }]);
    pages.mockResolvedValue([{ page_number: 4 }]);
    notes.mockResolvedValue([{ id: 'n' }]);
    sessions.mockResolvedValue([{ id: 's', title: 'Retention' }, { id: 't', title: 'Other' }]);
  });

  it('searches page text inside in: and path:', async () => {
    const found = await searchPalette('in:current -path:old retention', 'session-1');
    expect(found.pages).toEqual([{ page_number: 4 }]);
    expect(pages).toHaveBeenCalledWith('retention', 12, expect.objectContaining({
      inFilter: 'current', inNegate: false, pathFilter: 'old', pathNegate: true, currentSessionId: 'session-1',
    }));
  });

  it('keeps the other groups when one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    notes.mockRejectedValue(new Error('locked'));
    const found = await searchPalette('retention');
    expect(found.notes).toEqual([]);
    expect(found.documents).toEqual([{ id: 'd' }]);
    expect(found.pages).toEqual([{ page_number: 4 }]);
    expect(found.sessions.map((s) => s.id)).toEqual(['s']);
  });

  it('skips page text when there is only a filter, and everything in command mode', async () => {
    await searchPalette('in:current ');
    expect(pages).not.toHaveBeenCalled();
    documents.mockClear();
    await searchPalette('> settings');
    expect(documents).not.toHaveBeenCalled();
  });
});
