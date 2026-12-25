import { describe, expect, it } from 'vitest';
import { surnames } from './authors';
import { readBibliography } from './bibliography';
import { pageOf } from './fixtures';
import { bodyLines } from './lines';
import type { CitationPage } from './types';

const read = (...pages: CitationPage[]) => readBibliography(bodyLines(pages));
const filler = Array.from({ length: 20 }, (_, i) => `Body text of the paper, line ${String.fromCharCode(97 + i)}.`);
const numbered = Array.from({ length: 6 }, (_, i) => `[${i + 1}] Ann Lee. A title number ${i + 1}. In Proc., 201${i}.`);

describe('readBibliography', () => {
  it('splits a numbered list and joins its lines', () => {
    const rows = [...filler, 'References', ...numbered.slice(0, 2), 'distribu-', 'tional semantics', ...numbered.slice(2)];
    const entries = read(pageOf(rows));
    expect(entries.map((e) => e.label)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(entries[1].text).toBe('[2] Ann Lee. A title number 2. In Proc., 2011. distributional semantics');
  });

  it('finds a numbered list without a heading', () => {
    expect(read(pageOf([...filler, ...numbered]))).toHaveLength(6);
  });

  it('does not take numbered sections for the list', () => {
    const sections = [1, 2, 3, 4, 5].flatMap((n) => [`${n} Section title here`, ...filler.map((l) => `${l} (Lee, 2017)`)]);
    const refs = ['Ann Lee. 2017. First title. ACL.', 'Bo Chen. 2018. Second title. ACL.'].flatMap((text) => [{ text }, { text: 'continued', x: 60 }]);
    expect(read(pageOf([...sections, 'References', ...refs])).map((e) => e.authors[0])).toEqual(['lee', 'chen']);
  });

  it('splits names by the hanging indent', () => {
    const refs = [
      { text: 'Matthew Peters, Mark Neumann, and Luke' },
      { text: 'Zettlemoyer. 2018a. Deep contextualized words.', x: 60 },
      { text: 'Fu Sun and Yang Liu. 2018. U-net.' },
      { text: 'In arXiv.', x: 60 },
    ];
    const entries = read(pageOf([...filler, 'References', ...refs]));
    expect(entries.map((e) => [e.authors, e.years])).toEqual([
      [['peters', 'neumann', 'zettlemoyer'], ['2018a']],
      [['sun', 'liu'], ['2018']],
    ]);
  });

  it('splits names without an indent by the first author', () => {
    const refs = Array.from({ length: 9 }, (_, i) => [`Merton RK, Lee A. 19${60 + i}.`, 'Science in a society that grows. Science', '159:56-63.']).flat();
    expect(read(pageOf([...filler, 'References', ...refs]))).toHaveLength(9);
  });

  it('is empty without a list', () => {
    expect(read(pageOf(filler))).toEqual([]);
    expect(read()).toEqual([]);
  });
});

describe('bodyLines', () => {
  it('drops headers, footers and page numbers', () => {
    const pages = [1, 2, 3].map((n) => pageOf([`Journal of Tests, page ${n}`, `Only on page ${'abc'[n - 1]}`, String(n)]));
    expect(bodyLines(pages).map((l) => l.text)).toEqual(['Only on page a', 'Only on page b', 'Only on page c']);
  });
});

describe('surnames', () => {
  it('reads both name orders', () => {
    expect(surnames('Albers C, Van Essen DC. 2018. When power')).toEqual(['albers', 'vanessen']);
    expect(surnames('Addessi, E., and Paglieri, F. (2013). Delay')).toEqual(['addessi', 'paglieri']);
    expect(surnames('Rami Al-Rfou, Fien De Meulder. Character-level models. 2018')).toEqual(['alrfou', 'demeulder']);
    expect(surnames('Munafò MR, Nosek BA. 2017.')).toEqual(['munafo', 'nosek']);
  });
});
