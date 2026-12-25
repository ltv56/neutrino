import { describe, expect, it } from 'vitest';
import { citedAt, linksFor, type PageCitation } from './citedAt';
import type { Box } from './types';

const reference = (text: string, top = 640) => ({ text, authors: [], page: 9, x: 50, top });
const cite = (n: number, boxes: Box[], more: Partial<PageCitation> = {}): PageCitation => ({
  reference: reference(`[${n}]`, 700 - n),
  boxes,
  isLinked: false,
  paper: null,
  citing: [],
  ...more,
});
const range: Box = [100, 698, 115, 708];
const texts = (found: PageCitation[]): string[] => found.map((c) => c.reference.text);

describe('citedAt', () => {
  it('finds all of a range, papers in the library first, each once', () => {
    const paper = { id: 'a', paper_title: 'A', doi: null, arxiv_id: null, page1: '', page_count: 3, reference_count: null };
    const all = [cite(4, [range]), cite(5, [range]), cite(6, [range], { paper }), cite(5, [range]), cite(9, [[200, 698, 205, 708]])];
    expect(texts(citedAt(all, [100, 696, 105, 710]))).toEqual(['[6]', '[4]', '[5]']);
  });

  it('is empty away from a citation', () => {
    expect(citedAt([cite(4, [range])], [300, 698, 305, 708])).toEqual([]);
  });
});

describe('linksFor', () => {
  it('makes a link to the reference where the PDF has none', () => {
    expect(linksFor([cite(4, [range]), cite(5, [range], { isLinked: true })])).toEqual([
      { rect: range, dest: [8, { name: 'XYZ' }, 50, 696] },
    ]);
  });
});
