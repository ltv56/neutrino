import { describe, expect, it } from 'vitest';
import { describeEntry, type ReferenceEntry } from './bibliography';
import { pageOf } from './fixtures';
import { linesOf } from './lines';
import { findInLibrary, paperTitle, toLibraryPaper } from './library';

const entry = (text: string): ReferenceEntry => describeEntry({ page: 9, x: 50, y: 0, height: 10, label: null, lines: [], text });
const paper = (id: string, title: string, page1 = '', ids: { doi?: string; arxivId?: string } = {}) =>
  toLibraryPaper({ id, paper_title: title, page1, doi: ids.doi ?? null, arxiv_id: ids.arxivId ?? null });

const library = [
  paper('attention', 'Attention Is All You Need', 'arXiv:1706.03762v7 Ashish Vaswani, Noam Shazeer', { arxivId: '1706.03762' }),
  paper('hacking', 'The Extent and Consequences of P-Hacking in Science', 'Megan L. Head, Luke Holman doi:10.1371/journal.pbio.1002106', { doi: '10.1371/journal.pbio.1002106' }),
  paper('waves', 'Observation of Gravitational Waves', 'B. P. Abbott DOI: 10.1103/PhysRevLett.116.061102', { doi: '10.1103/physrevlett.116.061102' }),
  paper('unnamed', ''),
];
const find = (text: string): string | undefined => findInLibrary(entry(text), library)?.id;

describe('findInLibrary', () => {
  it('trusts an id', () => {
    expect(find('A. Vaswani et al. CoRR, abs/1706.03762, 2017')).toBe('attention');
    expect(find('Head ML. 2015. Hacking. doi: 10.1371/ journal.pbio.1002106.')).toBe('hacking');
    expect(find('[4] B. P. Abbott et al., Phys. Rev. Lett. 116, 061102 (2016).')).toBe('waves');
  });

  it('does not trust an id that page one does not show: it may be of a cited paper', () => {
    const wrong = [paper('mine', 'My Own Paper On Things', 'Ann Lee', { arxivId: '1706.03762', doi: '10.1371/journal.pbio.1002106' })];
    expect(findInLibrary(entry('A. Vaswani et al. CoRR, abs/1706.03762, 2017'), wrong)).toBeNull();
    expect(findInLibrary(entry('Head ML. 2015. doi: 10.1371/journal.pbio.1002106.'), wrong)).toBeNull();
  });

  it('else needs the whole title and an author in common', () => {
    expect(find('Ashish Vaswani and Noam Shazeer. 2017. Attention is all you need. In NIPS.')).toBe('attention');
    expect(find('Head ML, Holman L (2015) The extent and conse- quences of p-hacking in science. PLoS Biol 13')).toBe('hacking');
    expect(find('Someone Else. 2020. Attention is all you need. In NIPS.')).toBeUndefined();
  });

  it('is not fooled by a longer title or by work about the paper', () => {
    expect(find('Vaswani A. 2021. Attention is all you need in speech separation. ICASSP.')).toBeUndefined();
    expect(find('Head ML (2015) Data from: The extent and consequences of p-hacking in science. Dryad.')).toBeUndefined();
    expect(find('Head ML (2016) Comment on "The extent and consequences of p-hacking in science". PLoS')).toBeUndefined();
  });

  it('says nothing when two papers have the title', () => {
    const twice = [library[0], paper('copy', 'Attention Is All You Need', 'Ashish Vaswani')];
    expect(findInLibrary(entry('Ashish Vaswani. 2017. Attention is all you need. NIPS.'), twice)).toBeNull();
  });
});

describe('paperTitle', () => {
  const lines = linesOf(
    pageOf([
      { text: 'arXiv:1706.03762v7 [cs.CL] 2 Aug 2023', size: 20 },
      { text: 'P', size: 40 },
      { text: 'A Longer Title That Takes', size: 17 },
      { text: 'Two Lines', size: 17 },
      'Ann Lee, Bo Chen',
    ]),
    1
  );

  it('is the largest text on page one', () => {
    expect(paperTitle(lines, null)).toBe('A Longer Title That Takes Two Lines');
    expect(paperTitle(lines, 'Microsoft Word - final v2.docx')).toBe('A Longer Title That Takes Two Lines');
  });

  it('is the one in the file when page one shows it too', () => {
    expect(paperTitle(lines, 'A longer title that takes two lines')).toBe('A longer title that takes two lines');
  });

  it('is empty when nothing looks like a title', () => {
    expect(paperTitle(linesOf(pageOf(['1', 'Scan 02']), 1), null)).toBe('');
    const contents = ['TEST 1 .......... 1', 'LISTENING AND READING KEYS .......... 110'];
    expect(paperTitle(linesOf(pageOf(contents), 1), null)).toBe('');
    expect(paperTitle(linesOf(pageOf(Array(30).fill('A page of plain text in one size.')), 1), null)).toBe('');
  });
});
