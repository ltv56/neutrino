import { describe, expect, it } from 'vitest';
import { currentEntry, readOutline } from './pdfOutline';

const node = (title: unknown, dest: unknown, items: unknown[] = []) => ({ title, dest, items });

describe('readOutline', () => {
  it('lists every level in reading order', () => {
    expect(readOutline([node('Model', 'section.3', [node('Attention', 'subsection.3.2', [node('Multi-Head', ['x'])])]), node('Training', 'section.5')])).toEqual([
      { title: 'Model', level: 0, dest: 'section.3' },
      { title: 'Attention', level: 1, dest: 'subsection.3.2' },
      { title: 'Multi-Head', level: 2, dest: ['x'] },
      { title: 'Training', level: 0, dest: 'section.5' },
    ]);
  });

  it('cleans titles and skips empty ones, keeping what is under them', () => {
    expect(readOutline([node('  3.1\r\n Encoder\u0000 ', 'a'), node(' ', 'b', [node('Kept', 'c')]), node(undefined, 'd')])).toEqual([
      { title: '3.1 Encoder', level: 0, dest: 'a' },
      { title: 'Kept', level: 0, dest: 'c' },
    ]);
  });

  it('sends a heading without a place to its first part, and drops one that has none', () => {
    expect(readOutline([node('Part I', null, [node('Chapter 1', 'c1')]), node('Web', null), node('Empty', '', [node('Also empty', null)])])).toEqual([
      { title: 'Part I', level: 0, dest: 'c1' },
      { title: 'Chapter 1', level: 1, dest: 'c1' },
    ]);
  });

  it('takes a PDF without an outline', () => {
    expect(readOutline(null)).toEqual([]);
    expect(readOutline([])).toEqual([]);
    expect(readOutline([null, 'x'])).toEqual([]);
  });
});

describe('currentEntry', () => {
  const at = (page: number, top: number | null = null) => ({ page, left: null, top });
  // PDF units: y grows upwards, so the view runs from a high top to a low bottom
  const view = (page: number, top = 800, bottom = 0) => ({ page, top, bottom });
  const spots = [at(2, 700), at(3, 600), at(4, 750), at(4, 200), null, at(7)];

  it('is the last section that started above the middle of the view', () => {
    expect(currentEntry(spots, view(4))).toBe(2);
    expect(currentEntry(spots, view(4, 400, 0))).toBe(3);
    expect(currentEntry(spots, view(5))).toBe(3);
    expect(currentEntry(spots, view(9))).toBe(5);
  });

  it('is nothing before the first section', () => {
    expect(currentEntry(spots, view(1))).toBe(-1);
    expect(currentEntry([], view(1))).toBe(-1);
    expect(currentEntry([null], view(1))).toBe(-1);
  });

  it('is the deepest of several that start at the same place', () => {
    expect(currentEntry([at(2, 700), at(2, 700)], view(2))).toBe(1);
  });

  it('goes by place, not by order in the list', () => {
    expect(currentEntry([at(9), at(2), at(3)], view(4))).toBe(2);
  });

  it('stays on the entry just picked while its place is in view', () => {
    expect(currentEntry(spots, view(4), 3)).toBe(3);
    expect(currentEntry(spots, view(4, 800, 400), 3)).toBe(2);
    expect(currentEntry(spots, view(5), 3)).toBe(3);
    expect(currentEntry(spots, view(4), 4)).toBe(2);
    expect(currentEntry(spots, view(7), 5)).toBe(5);
  });
});
