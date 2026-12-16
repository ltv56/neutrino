import { describe, expect, it } from 'vitest';
import { diffNewIds, occurrenceKeys } from './newIds';

describe('diffNewIds', () => {
  it('reports nothing on the first load', () => {
    expect(diffNewIds(null, ['a', 'b'])).toEqual(new Set());
  });

  it('reports ids that were not there before', () => {
    expect(diffNewIds(new Set(['a', 'b']), ['a', 'b', 'c'])).toEqual(new Set(['c']));
  });

  it('reports nothing when rows only go away', () => {
    expect(diffNewIds(new Set(['a', 'b']), ['a'])).toEqual(new Set());
  });

  it('ignores a reorder', () => {
    expect(diffNewIds(new Set(['a', 'b']), ['b', 'a'])).toEqual(new Set());
  });

  it('handles duplicates and an empty list', () => {
    expect(diffNewIds(new Set(['a']), ['a', 'c', 'c'])).toEqual(new Set(['c']));
    expect(diffNewIds(new Set(['a']), [])).toEqual(new Set());
    expect(diffNewIds(new Set(), ['a'])).toEqual(new Set(['a']));
  });
});

describe('occurrenceKeys', () => {
  it('keeps the same key for the same text across reloads', () => {
    const before = occurrenceKeys(['BERT', 'GPT']);
    const after = occurrenceKeys(['BERT', 'GPT', 'Attention']);
    expect(diffNewIds(new Set(before), after).size).toBe(1);
    expect(after.slice(0, 2)).toEqual(before);
  });

  it('gives repeated text distinct keys', () => {
    const keys = occurrenceKeys(['BERT', 'BERT', 'GPT']);
    expect(new Set(keys).size).toBe(3);
    expect(diffNewIds(new Set(occurrenceKeys(['BERT'])), occurrenceKeys(['BERT', 'BERT'])).size).toBe(1);
  });

  it('is not confused by text that looks like a counter', () => {
    const keys = occurrenceKeys(['a', 'a', 'a#1', '1:a']);
    expect(new Set(keys).size).toBe(4);
  });
});
