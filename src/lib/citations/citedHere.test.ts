import { describe, expect, it } from 'vitest';
import { citedHere, nextPlace } from './citedHere';
import type { PaperCitation, Reference } from './index';
import type { PaperFacts } from './library';
import type { Box } from './types';

const reference = (text: string): Reference => ({ text, authors: [], page: 9, x: 0, top: 0 });
const paper = (id: string): PaperFacts => ({ id, paper_title: id, doi: null, arxiv_id: null, page1: '', page_count: 10, reference_count: null });
const box = (x: number): Box => [x, 0, x + 5, 5];
const at = (page: number, ref: number, x = 0): PaperCitation => ({ page, reference: ref, boxes: [box(x)], isLinked: true });

describe('citedHere', () => {
  const references = [reference('A'), reference('B'), reference('C'), reference('A, preprint')];

  it('lists the papers in the library, the most cited first, with every place in page order', () => {
    const citations = [at(1, 0), at(2, 2), at(3, 1), at(5, 2, 7), at(4, 2, 3)];
    const list = citedHere({ references, citations }, [paper('a'), null, paper('c'), null]);
    expect(list.map((cited) => cited.paper.id)).toEqual(['c', 'a']);
    expect(list[0].places).toEqual([
      { page: 2, boxes: [box(0)] },
      { page: 4, boxes: [box(3)] },
      { page: 5, boxes: [box(7)] },
    ]);
  });

  it('keeps the order of the text for papers cited as often', () => {
    const citations = [at(1, 2), at(2, 0)];
    expect(citedHere({ references, citations }, [paper('a'), null, paper('c'), null]).map((cited) => cited.reference.text)).toEqual(['C', 'A']);
  });

  it('joins two references to the same paper', () => {
    const list = citedHere({ references, citations: [at(1, 0), at(2, 3)] }, [paper('a'), null, null, paper('a')]);
    expect(list).toHaveLength(1);
    expect(list[0].places.map(({ page }) => page)).toEqual([1, 2]);
  });

  it('leaves out a paper that is only in the list of references', () => {
    expect(citedHere({ references, citations: [] }, [paper('a'), null, null, null])).toEqual([]);
  });
});

describe('nextPlace', () => {
  const places = [2, 4, 4, 7].map((page) => ({ page, boxes: [] }));

  it('starts on the page in view or the next one that has a place', () => {
    expect(nextPlace(places, null, 4)).toBe(1);
    expect(nextPlace(places, null, 5)).toBe(3);
  });

  it('starts at the top when the rest of the paper has none', () => {
    expect(nextPlace(places, null, 9)).toBe(0);
  });

  it('goes on from the last one, and round', () => {
    expect(nextPlace(places, 1, 4)).toBe(2);
    expect(nextPlace(places, 3, 7)).toBe(0);
  });
});
