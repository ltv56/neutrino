import { describe, expect, it } from 'vitest';
import { matchesFilter } from './sidebarFilter';

describe('matchesFilter', () => {
  it('matches everything on an empty or blank query', () => {
    expect(matchesFilter('Anything', '')).toBe(true);
    expect(matchesFilter('Anything', '   ')).toBe(true);
  });

  it('ignores case', () => {
    expect(matchesFilter('Attention Is All You Need', 'ATTENTION')).toBe(true);
    expect(matchesFilter('attention', 'Attention')).toBe(true);
  });

  it('ignores Vietnamese diacritics in the title', () => {
    expect(matchesFilter('Nghiên cứu', 'nghien cuu')).toBe(true);
    expect(matchesFilter('Định lý', 'dinh')).toBe(true);
    expect(matchesFilter('Đại số', 'dai so')).toBe(true);
  });

  it('ignores diacritics in the query', () => {
    expect(matchesFilter('Nghien cuu', 'nghiên')).toBe(true);
    expect(matchesFilter('dinh ly', 'Đinh')).toBe(true);
  });

  it('matches a substring in the middle and trims the query', () => {
    expect(matchesFilter('A survey of graph networks', 'graph')).toBe(true);
    expect(matchesFilter('A survey of graph networks', '  graph ')).toBe(true);
  });

  it('rejects titles without the substring', () => {
    expect(matchesFilter('A survey of graph networks', 'transformer')).toBe(false);
  });
});
