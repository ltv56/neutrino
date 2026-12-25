import { describe, expect, it } from 'vitest';
import { byAuthorYear } from './authorYear';
import { describeEntry, type ReferenceEntry } from './bibliography';
import { findCitations } from './index';
import { pageOf, raised } from './fixtures';
import type { CitationPage, PageLink } from './types';

const entry = (text: string): ReferenceEntry => describeEntry({ page: 9, x: 50, y: 0, height: 10, label: null, lines: [], text });
const cited = (pages: CitationPage[]): (string | null)[] => findCitations(pages).citations.map((c) => c.entry.label ?? c.entry.authors[0]);

const list = Array.from({ length: 12 }, (_, i) => `[${i + 1}] Ann Lee. A title number ${i + 1}. In Proc., 20${10 + i}.`);
const refs = pageOf(['References', ...list]);
const linkTo = (n: number, rect: PageLink['rect'], y: number | null = 700 - n * 12 + 10): PageLink => ({
  rect,
  name: `ref${n}`,
  spot: { page: 2, x: y === null ? null : 50, y },
});

describe('citations by number', () => {
  it('reads lists and ranges', () => {
    const reach = 'Seen in [3, 5], again [7–10] and [1].';
    expect(cited([pageOf([reach]), refs])).toEqual(['3', '5', '7', '8', '9', '10', '1']);
  });

  it('leaves out intervals and numbers past the list', () => {
    const text = pageOf(['Seen in [1-5]. The median was 7 [2 − 11], the year [2015], the set [0, 1] and [99].']);
    expect(cited([text, refs])).toEqual(['1', '2', '3', '4', '5']);
  });

  it('reads raised numbers, but not the addresses of the authors', () => {
    const first: CitationPage = {
      items: [
        ...raised(700, 'Ann Lee', '1,2').map((i) => ({ ...i, endsLine: false })),
        ...raised(700, 'Bo Chen', '3').map((i) => ({ ...i, x: i.x + 45 })),
        ...raised(600, 'as shown before', '4–8'),
      ],
      links: [],
    };
    expect(cited([first, refs])).toEqual(['4', '5', '6', '7', '8']);
  });

  it('follows a link to its line, or to its page by the number', () => {
    const text = 'Seen in [3] and [5].';
    const at = (part: string): PageLink['rect'] => [50 + text.indexOf(part) * 5, 698, 55 + text.indexOf(part) * 5, 710];
    expect(cited([pageOf([text], [linkTo(3, at('3')), linkTo(5, at('5'), null)]), refs])).toEqual(['3', '5']);
  });

  it('fills the middle of a linked range, and trusts no other number once there are links', () => {
    const text = 'Seen in [4–6]. We chose it from the set [1, 2].';
    const at = (part: string): PageLink['rect'] => [50 + text.indexOf(part) * 5, 698, 55 + text.indexOf(part) * 5, 710];
    expect(cited([pageOf([text], [linkTo(4, at('4')), linkTo(6, at('6'))]), refs]).sort()).toEqual(['4', '5', '6']);
  });

  it('ignores links to other places', () => {
    const toFigure: PageLink = { rect: [50, 698, 80, 710], name: 'figure.1', spot: { page: 1, x: 50, y: 300 } };
    expect(cited([pageOf(['Figure 1 shows it.'], [toFigure]), refs])).toEqual([]);
  });
});

describe('citations by name', () => {
  const people = [
    entry('Yinhan Liu, Myle Ott, and Naman Goyal. 2019. RoBERTa.'),
    entry('Xin Li, Bo Chen, and Ann Lee. 2019. Another title.'),
    entry('Kanai R, Rees G. 2011. The structural basis.'),
    entry('Kanai R, Dodd M, Rees G. 2011. Distractibility.'),
    entry('Peters M, Neumann M, Iyyer M. 2018a. Deep words.'),
    entry('Peters M, Neumann M, Zettlemoyer L. 2018b. Dissecting.'),
    entry('van der Berg A. 2015. A title.'),
  ];
  const find = (text: string, order?: number): string | undefined => byAuthorYear(people, text, order)?.text.split('. ').at(-1);

  it('tells names, pairs and groups apart', () => {
    expect(find('Liu et al., 2019')).toBe('RoBERTa.');
    expect(find('Li et al., 2019')).toBe('Another title.');
    expect(find('Kanai and Rees, 2011')).toBe('The structural basis.');
    expect(find('Kanaietal.,2011')).toBe('Distractibility.');
    expect(find('Peters et al. (2018b)')).toBe('Dissecting.');
    expect(find('Berg, 2015')).toBe('A title.');
  });

  it('says nothing when two entries fit or none does', () => {
    expect(find('Peters et al., 2018')).toBeUndefined();
    expect(find('Peters et al., 2018', 6)).toBe('Dissecting.');
    expect(find('Liu et al., 2017')).toBeUndefined();
    expect(find('in 2019')).toBeUndefined();
  });

  it('reads them from the text, across a line break', () => {
    const body = ['It works (Liu et al., 2019; Li et', 'al., 2019). RoBERTa (Liu et al., 2019) is', 'better, as Liu et al. (2019) say.'];
    const names = ['Yinhan Liu, Myle Ott, and Naman', 'Xin Li, Bo Chen, and Ann'].flatMap((text) => [{ text }, { text: 'Goyal. 2019. Some title.', x: 60 }]);
    expect(cited([pageOf(body), pageOf(['References', ...names])])).toEqual(['liu', 'li', 'liu', 'liu']);
  });
});
