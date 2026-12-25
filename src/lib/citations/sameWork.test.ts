import { describe, expect, it } from 'vitest';
import { citingEach, referenceKeys } from './sameWork';

const isSame = (a: string, b: string): boolean => {
  const keys = new Set(referenceKeys(a));
  return referenceKeys(b).some((key) => keys.has(key));
};

describe('referenceKeys', () => {
  it('knows a work by its id', () => {
    expect(isSame('[3] A. Lee. CoRR, abs/1706.03762, 2017.', 'Lee, Ann. 2018. Other words here. arXiv:1706.03762.')).toBe(true);
    expect(isSame('Budd JM. 1999. One title. DOI: 10.1038/533452a, PMID: 1', '[8] Budd, Another, doi:10.1038/533452A.')).toBe(true);
  });

  it('joins a DOI that the PDF broke, and does not take half of one for the whole', () => {
    const whole = 'Lee A. 2013. First words here. doi: 10.1371/journal.pone.0066463';
    expect(isSame(whole, 'Ray B. 2014. Not the same words. doi: 10.1371/journal. pone.0066463')).toBe(true);
    expect(isSame(whole, 'Ray B. 2014. Not the same words. doi: 10. 1371/journal.pone.0066463, PMID: 2')).toBe(true);
    expect(isSame('Lee A. 2013. First words here. doi: 10.1371/journal', 'Ray B. 2014. Not the same words. doi: 10.1371/journal')).toBe(false);
  });

  it('knows it by title and first author, whatever the style', () => {
    const styles = [
      'Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey Hinton. 2016. Layer normalization of deep networks. In Proc. of ACL.',
      '[1] Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton. Layer normalization of deep networks. ICLR, 2016.',
      '12. Ba JL, Kiros JR, Hinton G. Layer normalization of deep networks. J Learn. 2016;4(2):11.',
      'Ba, J. L., Kiros, J. R., & Hinton, G. (2016). Layer Normalization of Deep Networks. Journal of Learning, 4.',
      '7. Ba, J. L., Kiros, J. R. & Hinton, G. Layer normal- ization of deep networks. J. Learn. 4, 11 (2016).',
      'J. L. Ba, J. R. Kiros, “Layer normalization of deep networks,” J. Learn., 2016.',
    ];
    for (const style of styles) expect(isSame(styles[0], style), style).toBe(true);
  });

  it('reads the author of a paper by one person', () => {
    const [one, two] = ['Ioannidis JP. 2005. Why most published research findings are false. PLoS Medicine 2:e124.', '36. Ioannidis JPA. Why most published research findings are false. PLoS Med 2005; 2: e124.'];
    expect(isSame(one, two)).toBe(true);
    expect(isSame(one, '4. Baker, M. 1,500 scientists lift the lid. Nature 533, 452–454 (2016).')).toBe(false);
    expect(isSame('Baker M. 2016. 1,500 scientists lift the lid. Nature 533:452', '4. Baker, M. 1,500 scientists lift the lid. Nature 533, 452–454 (2016).')).toBe(true);
  });

  it('knows it by volume and page where the titles differ', () => {
    expect(isSame('Rosenthal R. 1979. The file drawer problem. Psychological Bulletin 86:638–641.', '48. Rosenthal, R. File drawer problem and tolerance. Psychol. Bull. 86, 638–641 (1979).')).toBe(true);
  });

  it('keeps works apart that only look alike', () => {
    expect(isSame('Lee A. 2016. A title of some length. Nature 5:10.', 'Ray B. 2016. A title of some length. Nature 6:20.')).toBe(false);
    expect(isSame('Lee A. 2016. Introduction. Nature 5:10.', 'Lee A. 2017. Introduction. Science 6:20.')).toBe(false);
    expect(isSame('A. Einstein, Sitzungsber. K. Preuss. Akad. Wiss. 1, 688 (1916).', 'A. Einstein, Sitzungsber. K. Preuss. Akad. Wiss. 1, 154 (1918).')).toBe(false);
  });

  it('gives nothing for text that is not a reference', () => {
    expect(referenceKeys('')).toEqual([]);
    expect(referenceKeys('http://example.org')).toEqual([]);
  });
});

describe('citingEach', () => {
  it('gives each reference its papers, each once', () => {
    const found = [
      { key: 'doi:1', id: 'a', title: 'A' },
      { key: 'title:x', id: 'a', title: 'A' },
      { key: 'title:x', id: 'b', title: 'B' },
      { key: 'doi:9', id: 'c', title: 'C' },
    ];
    expect(citingEach([['doi:1', 'title:x'], [], ['doi:9']], found)).toEqual([[{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], [], [{ id: 'c', title: 'C' }]]);
  });
});
