import { describe, expect, it } from 'vitest';
import { splitPageSuffix } from './wikilink';

describe('splitPageSuffix', () => {
  it('splits #N, #pN, and #page=N suffixes', () => {
    expect(splitPageSuffix('Paper#5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
    expect(splitPageSuffix('Paper#p5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
    expect(splitPageSuffix('Paper#page=5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
  });

  it('splits optional @highlightId anchor suffix', () => {
    expect(splitPageSuffix('Paper#p3@hl_123-abc')).toEqual({
      title: 'Paper',
      page: 3,
      highlightId: 'hl_123-abc',
    });
    expect(splitPageSuffix('Paper#3@550e8400-e29b-41d4-a716-446655440000')).toEqual({
      title: 'Paper',
      page: 3,
      highlightId: '550e8400-e29b-41d4-a716-446655440000',
    });
  });

  it('leaves plain titles untouched', () => {
    expect(splitPageSuffix('Paper')).toEqual({ title: 'Paper', page: null, highlightId: null });
    expect(splitPageSuffix('Paper.pdf')).toEqual({ title: 'Paper.pdf', page: null, highlightId: null });
  });

  it('only strips a trailing page suffix when the title contains #', () => {
    expect(splitPageSuffix('C#notes#12')).toEqual({ title: 'C#notes', page: 12, highlightId: null });
  });

  it('ignores non-numeric fragments', () => {
    expect(splitPageSuffix('Paper#intro')).toEqual({ title: 'Paper#intro', page: null, highlightId: null });
    expect(splitPageSuffix('Paper#page=x')).toEqual({ title: 'Paper#page=x', page: null, highlightId: null });
  });

  it('does not treat a bare #N as an empty title', () => {
    expect(splitPageSuffix('#5')).toEqual({ title: '#5', page: null, highlightId: null });
  });
});
