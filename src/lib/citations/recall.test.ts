import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/types';
import { joinBroken, progressLabel, recall } from './recall';

const mark = (id: string, created_at: string, more: Partial<Highlight> = {}): Highlight => ({
  id,
  document_id: 'd',
  event_type: 'highlight',
  page_number: 1,
  position_data: {},
  content: id,
  created_at,
  updated_at: created_at,
  ...more,
});

describe('recall', () => {
  it('shows two: those with a comment first, then the newest', () => {
    const all = [mark('old', '2026-01-01'), mark('new', '2026-03-01'), mark('noted', '2026-02-01', { note: 'why?' }), mark('mid', '2026-02-02')];
    const { shown, more } = recall(all);
    expect(shown.map((h) => h.id)).toEqual(['noted', 'new']);
    expect(more).toBe(2);
  });

  it('leaves out bookmarks and highlights with nothing to read', () => {
    const all = [mark('b', '2026-01-01', { event_type: 'bookmark' }), mark('empty', '2026-01-01', { content: ' ' })];
    expect(recall(all)).toEqual({ shown: [], more: 0 });
    const figure = mark('fig', '2026-01-01', { content: undefined, position_data: { area: { x: 0, y: 0, width: 9, height: 9 } } });
    expect(recall([figure]).shown).toEqual([figure]);
  });
});

describe('joinBroken', () => {
  it('joins words that a line of the PDF broke', () => {
    expect(joinBroken('unidirec- tional models, pre-training and Seq- 2')).toBe('unidirectional models, pre-training and Seq- 2');
  });
});

describe('progressLabel', () => {
  it('says how far it was read', () => {
    expect(progressLabel(6, 15)).toBe('Read to page 6 of 15');
    expect(progressLabel(6, 0)).toBe('Read to page 6');
    expect(progressLabel(0, 15)).toBe('Not opened yet');
  });
});
