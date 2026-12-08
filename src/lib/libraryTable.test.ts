import { describe, expect, it } from 'vitest';
import { filterAndSortLibrary } from './libraryTable';
import type { Document } from '@/types';

const doc = (id: string, title: string, updated_at: string, reading_progress = 0): Document => ({
  id,
  title,
  file_path: `/docs/${id}.pdf`,
  content_type: 'pdf',
  reading_progress,
  created_at: updated_at,
  updated_at,
});

describe('filterAndSortLibrary', () => {
  const docs = [
    doc('1', 'BERT Pre-training', '2026-11-10T10:00:00Z', 12),
    doc('2', 'Attention Is All You Need', '2026-12-01T10:00:00Z', 4),
    doc('3', 'Nghiên cứu ngữ nghĩa', '2026-11-20T10:00:00Z', 0),
  ];

  it('filters by title ignoring case and Vietnamese diacritics', () => {
    const out = filterAndSortLibrary(docs, { query: 'nghien cuu', sortBy: 'title', sortDir: 'asc' });
    expect(out.map((d) => d.id)).toEqual(['3']);
  });

  it('sorts by title ascending and descending', () => {
    const asc = filterAndSortLibrary(docs, { query: '', sortBy: 'title', sortDir: 'asc' });
    const desc = filterAndSortLibrary(docs, { query: '', sortBy: 'title', sortDir: 'desc' });
    expect(asc.map((d) => d.id)).toEqual(['2', '1', '3']);
    expect(desc.map((d) => d.id)).toEqual(['3', '1', '2']);
  });

  it('sorts by updated date descending (newest first)', () => {
    const out = filterAndSortLibrary(docs, { query: '', sortBy: 'updated', sortDir: 'desc' });
    expect(out.map((d) => d.id)).toEqual(['2', '3', '1']);
  });

  it('sorts by reading progress descending', () => {
    const out = filterAndSortLibrary(docs, { query: '', sortBy: 'progress', sortDir: 'desc' });
    expect(out.map((d) => d.id)).toEqual(['1', '2', '3']);
  });

  it('sorts session membership first when sorting by session', () => {
    const out = filterAndSortLibrary(docs, {
      query: '',
      sortBy: 'session',
      sortDir: 'desc',
      sessionDocIds: new Set(['3']),
    });
    expect(out[0].id).toBe('3');
  });
});
