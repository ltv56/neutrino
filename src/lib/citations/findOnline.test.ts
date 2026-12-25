import { describe, expect, it } from 'vitest';
import { findOnline } from './findOnline';

describe('findOnline', () => {
  it('goes to arXiv first, where the PDF is free', () => {
    expect(findOnline('[4] Vaswani A. Attention is all you need. arXiv:1706.03762, 2017. doi:10.5555/3295222.3295349')).toBe(
      'https://arxiv.org/abs/1706.03762'
    );
  });

  it('goes to the DOI', () => {
    expect(findOnline('Head ML (2015) The extent of p-hacking. PLoS Biol 13. https://doi.org/10.1371/journal.pbio.1002106.')).toBe(
      'https://doi.org/10.1371/journal.pbio.1002106'
    );
  });

  it('keeps the signs of old DOIs out of the address', () => {
    expect(findOnline('A paper. doi: 10.1002/(SICI)1097-0258(19980815)17:15#1')).toBe(
      'https://doi.org/10.1002/(SICI)1097-0258(19980815)17%3A15%231'
    );
  });

  it('searches when the DOI is broken at the end of a line', () => {
    expect(findOnline('A paper on cells. Nature. doi:10.1038/s41586- 020-2649-2')).toMatch(/^https:\/\/scholar\.google\.com\/scholar\?q=/);
    expect(findOnline('A paper on cells. Nature. doi:10.1038/ s41586-020-2649-2')).toMatch(/^https:\/\/scholar\.google\.com\/scholar\?q=/);
  });

  it('searches for the text without its number, and not for all of a very long one', () => {
    expect(findOnline('[12] Paszke A. & Gross S. 2017. Automatic differ- entiation in PyTorch.')).toBe(
      `https://scholar.google.com/scholar?q=${encodeURIComponent('Paszke A. & Gross S. 2017. Automatic differentiation in PyTorch.')}`
    );
    const long = new URL(findOnline(`${'Someone A., '.repeat(80)}2020. A title.`)).searchParams.get('q') ?? '';
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long.endsWith('2020. A title.')).toBe(true);
  });
});
