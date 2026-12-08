import { describe, it, expect } from 'vitest';
import { splitMatchSegments, buildRecentItems } from './commandPalette';

describe('splitMatchSegments', () => {
  it('returns single non-matching segment when query is empty', () => {
    expect(splitMatchSegments('Attention Is All You Need', '')).toEqual([
      { text: 'Attention Is All You Need', match: false },
    ]);
  });

  it('highlights case-insensitive match preserving original casing', () => {
    expect(splitMatchSegments('Attention Is All You Need', 'all')).toEqual([
      { text: 'Attention Is ', match: false },
      { text: 'All', match: true },
      { text: ' You Need', match: false },
    ]);
  });

  it('highlights multiple tokens and merges overlapping ranges', () => {
    expect(splitMatchSegments('Scaled Dot-Product Attention', 'dot att')).toEqual([
      { text: 'Scaled ', match: false },
      { text: 'Dot', match: true },
      { text: '-Product ', match: false },
      { text: 'Att', match: true },
      { text: 'ention', match: false },
    ]);
  });

  it('returns original text when nothing matches', () => {
    expect(splitMatchSegments('BERT Pre-training', 'xyz')).toEqual([
      { text: 'BERT Pre-training', match: false },
    ]);
  });
});

describe('buildRecentItems', () => {
  it('merges documents and notes sorted by updated_at desc and strips markdown from notes', () => {
    const docs = [
      { id: 'd1', title: 'Attention', reading_progress: 4, updated_at: '2026-12-09T10:00:00Z' },
      { id: 'd2', title: 'BERT', reading_progress: 0, updated_at: '2026-12-08T10:00:00Z' },
    ];
    const notes = [
      {
        id: 'n1',
        title: 'Self-Attention',
        content: '# Heading\n\nKey note about **softmax** and [[Attention#page=4]]',
        updated_at: '2026-12-09T11:00:00Z',
      },
    ];

    const recents = buildRecentItems(docs, notes, 5);
    expect(recents.map((r) => r.id)).toEqual(['n1', 'd1', 'd2']);
    expect(recents[0].kind).toBe('note');
    expect(recents[0].subtitle).not.toContain('**');
    expect(recents[0].subtitle).not.toContain('# ');
    expect(recents[1].subtitle).toBe('PDF • p.4');
    expect(recents[2].subtitle).toBe('PDF');
  });

  it('respects the item limit', () => {
    const docs = Array.from({ length: 8 }, (_, i) => ({
      id: `d${i}`,
      title: `Paper ${i}`,
      reading_progress: 0,
      updated_at: `2026-12-0${i + 1}T00:00:00Z`,
    }));
    expect(buildRecentItems(docs, [], 4)).toHaveLength(4);
  });
});
