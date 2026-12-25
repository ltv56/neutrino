import { describe, expect, it } from 'vitest';
import { formatAgo, pageCount, recentNotes, recentPapers } from './home';

const doc = (id: string, reading_progress: number, updated_at: string) => ({ id, reading_progress, updated_at });

describe('recentPapers', () => {
  it('continues the paper read last and lists opened ones before unopened', () => {
    const result = recentPapers([
      doc('new-unopened', 0, '2026-05-09T00:00:00Z'),
      doc('older', 3, '2026-05-01T00:00:00Z'),
      doc('latest', 4, '2026-05-02T00:00:00Z'),
    ]);
    expect(result.current?.id).toBe('latest');
    expect(result.others.map((d) => d.id)).toEqual(['older', 'new-unopened']);
  });

  it('has nothing to continue when no paper was opened', () => {
    const result = recentPapers([doc('a', 0, '2026-05-01T00:00:00Z')]);
    expect(result.current).toBeNull();
    expect(result.others.map((d) => d.id)).toEqual(['a']);
  });

  it('keeps four others', () => {
    const docs = [1, 2, 3, 4, 5, 6].map((n) => doc(`d${n}`, 1, `2026-05-0${n}T00:00:00Z`));
    expect(recentPapers(docs).others.map((d) => d.id)).toEqual(['d5', 'd4', 'd3', 'd2']);
  });
});

describe('recentNotes', () => {
  it('returns the four notes edited last', () => {
    const notes = [1, 3, 5, 2, 4].map((n) => ({ id: `n${n}`, updated_at: `2026-05-0${n}T00:00:00Z` }));
    expect(recentNotes(notes).map((n) => n.id)).toEqual(['n5', 'n4', 'n3', 'n2']);
  });

  it('leaves out notes that wait in the inbox, older copies too', () => {
    const notes = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `n${n}`, updated_at: `2026-05-0${n}T00:00:00Z` }));
    const shown = recentNotes(notes, [{ id: 'n6', copies: ['n4', 'n3'] }]);
    expect(shown.map((n) => n.id)).toEqual(['n5', 'n2', 'n1']);
  });
});

describe('pageCount', () => {
  it('reads the stored metadata, as text or object', () => {
    expect(pageCount('{"page_count":16}')).toBe(16);
    expect(pageCount({ page_count: 3 })).toBe(3);
  });

  it('is null when missing or broken', () => {
    for (const value of [null, undefined, '', 'nope', 'null', '{}', '{"page_count":0}']) {
      expect(pageCount(value)).toBeNull();
    }
  });
});

describe('formatAgo', () => {
  const now = new Date(2026, 4, 10, 12, 0);
  const at = (day: number, hour: number, minute: number): string => new Date(2026, 4, day, hour, minute).toISOString();

  it('uses minutes and hours within the day', () => {
    expect(formatAgo(at(10, 12, 0), now)).toBe('just now');
    expect(formatAgo(at(10, 11, 48), now)).toBe('12 min ago');
    expect(formatAgo(at(10, 9, 30), now)).toBe('2 h ago');
  });

  it('uses days, then a date', () => {
    expect(formatAgo(at(9, 23, 0), now)).toBe('yesterday');
    expect(formatAgo(at(6, 12, 0), now)).toBe('4 days ago');
    expect(formatAgo(at(1, 12, 0), now)).toBe('1 May');
    expect(formatAgo(new Date(2025, 4, 1).toISOString(), now)).toBe('1 May 2025');
  });

  it('is empty for a bad stamp', () => {
    expect(formatAgo('nope', now)).toBe('');
  });
});
