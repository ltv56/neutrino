import { beforeEach, describe, expect, it, vi } from 'vitest';
import { documentService } from './documents';
import { findLinkTarget } from './linkTarget';
import { noteService } from './notes';

vi.mock('./documents', () => ({ documentService: { getAll: vi.fn() } }));
vi.mock('./notes', () => ({ noteService: { search: vi.fn() } }));

const documents = [
  { id: 'd1', title: 'bert_paper.pdf' },
  { id: 'd2', title: 'Attention Is All You Need' },
];

beforeEach(() => {
  vi.mocked(documentService.getAll).mockResolvedValue(documents as never);
  vi.mocked(noteService.search).mockResolvedValue([
    { id: 'n1', title: 'BERT vs GPT' },
    { id: 'n2', title: 'BERT' },
  ] as never);
});

describe('findLinkTarget', () => {
  it('needs the whole title of a note, in any case', async () => {
    expect(await findLinkTarget('bert')).toEqual({ kind: 'note', id: 'n2', title: 'BERT' });
  });

  it('falls back to a document when no note has the name', async () => {
    expect(await findLinkTarget('attention is all you need')).toEqual({
      kind: 'document', id: 'd2', title: 'Attention Is All You Need', page: null, highlightId: null,
    });
  });

  it('keeps the page and the highlight, with or without the extension', async () => {
    expect(await findLinkTarget('doc:bert_paper#p3@hl-1|claim')).toEqual({
      kind: 'document', id: 'd1', title: 'bert_paper.pdf', page: 3, highlightId: 'hl-1',
    });
    expect(await findLinkTarget('Attention Is All You Need.pdf#2')).toMatchObject({ id: 'd2', page: 2 });
  });

  it('does not take a note for a doc: link', async () => {
    expect(await findLinkTarget('doc:BERT')).toBeNull();
  });

  it('is null for a name nothing has yet', async () => {
    expect(await findLinkTarget('Longformer')).toBeNull();
  });
});
