import { describe, it, expect, vi, beforeEach } from 'vitest';

const notes: Record<string, { id: string; title: string } | null> = {};
vi.mock('./notes', () => ({
  noteService: { getById: vi.fn(async (id: string) => notes[id] ?? null) },
}));
vi.mock('./documents', () => ({
  documentService: {
    getById: vi.fn(async (id: string) => {
      if (id === 'gone') throw new Error('not found');
      return { title: `Paper ${id}` };
    }),
  },
}));
vi.mock('./tabPositionTracker', () => ({
  tabPositionTracker: { getPosition: vi.fn(() => ({ currentPage: 4, scrollPosition: 10 })) },
}));
vi.mock('@/constants/tabs', () => ({
  createEmptyTab: (id?: string) => ({ id: id ?? 'empty-new', title: 'New tab', type: 'welcome' }),
  createDocumentTab: (documentId: string, title: string) => ({ id: `doc-${documentId}`, title, type: 'document', documentId }),
  createNoteTab: (noteId: string, title: string) => ({ id: `note-${noteId}`, title, type: 'note', noteId }),
}));

import { restoreTabs, serializeTab } from './tabRestore';

beforeEach(() => {
  for (const k of Object.keys(notes)) delete notes[k];
});

describe('restoreTabs', () => {
  it('drops documents and notes that no longer exist', async () => {
    notes.n1 = { id: 'n1', title: 'Kept' };
    const tabs = await restoreTabs(
      [
        { id: 'a', type: 'document', title: 'x', documentId: 'gone' },
        { id: 'b', type: 'document', title: 'x', documentId: 'd1' },
        { id: 'c', type: 'note', title: 'x', noteId: 'n1' },
        { id: 'd', type: 'note', title: 'x', noteId: 'missing' },
      ],
      { keepWelcome: true }
    );
    expect(tabs.map((t) => t.id)).toEqual(['doc-d1', 'note-n1']);
    expect(tabs[0].title).toBe('Paper d1');
  });

  it('gives a repeated welcome id a fresh one, and skips welcome tabs in a split pane', async () => {
    const saved = [
      { id: 'w', type: 'welcome' as const, title: 'New tab' },
      { id: 'w', type: 'welcome' as const, title: 'New tab' },
    ];
    expect((await restoreTabs(saved, { keepWelcome: true })).map((t) => t.id)).toEqual(['w', 'empty-new']);
    expect(await restoreTabs(saved, { keepWelcome: false })).toEqual([]);
  });

  it('restores library and sessions tabs under fixed ids', async () => {
    const tabs = await restoreTabs([{ id: 'x', type: 'library', title: 'Library' }], { keepWelcome: true });
    expect(tabs).toEqual([{ id: 'tab-library', title: 'Library', type: 'library' }]);
  });
});

describe('serializeTab', () => {
  it('adds the reader position', () => {
    expect(serializeTab({ id: 'doc-1', title: 'P', type: 'document', documentId: '1' })).toMatchObject({
      id: 'doc-1',
      currentPage: 4,
      scrollPosition: 10,
    });
  });

  it('skips tabs without a type', () => {
    expect(serializeTab({ id: 'x', title: 'X' } as never)).toBeNull();
  });
});

describe('restoreTabs trash', () => {
  it('restores the trash tab', async () => {
    const tabs = await restoreTabs([{ id: 'tab-trash', type: 'trash', title: 'Trash' }], { keepWelcome: true });
    expect(tabs).toEqual([{ id: 'tab-trash', title: 'Trash', type: 'trash' }]);
  });

  it('restores the inbox tab', async () => {
    const tabs = await restoreTabs([{ id: 'tab-inbox', type: 'inbox', title: 'Inbox' }], { keepWelcome: true });
    expect(tabs).toEqual([{ id: 'tab-inbox', title: 'Inbox', type: 'inbox' }]);
  });
});
