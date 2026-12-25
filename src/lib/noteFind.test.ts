import { describe, expect, it } from 'vitest';
import { findInNote, findToReplace, nextMatch } from './noteFind';

const words = (text: string, found: { from: number; to: number }[]): string[] => found.map(({ from, to }) => text.slice(from, to));
const find = (text: string, query: string): string[] => words(text, findInNote(text, query));
const replaceable = (text: string, query: string): string[] => words(text, findToReplace(text, query));
const quote = '> "The attention function" — ![[doc:attention.pdf#p4@ab-12]]';

describe('findInNote', () => {
  it('ignores case and accents, like the search in a PDF', () => {
    expect(find('Cơ chế chú ý. Chu Y, CHÚ Ý.', 'chu y')).toEqual(['chú ý', 'Chu Y', 'CHÚ Ý']);
    expect(find('đường Đi', 'd')).toEqual(['đ', 'Đ']);
  });

  it('gives places in the text as it is stored', () => {
    expect(findInNote('a **chú ý** b', 'chu')).toEqual([{ from: 4, to: 7 }]);
    expect(find('😀 ý', 'y')).toEqual(['ý']);
  });

  it('finds nothing for an empty query', () => {
    expect(find('abc', '')).toEqual([]);
    expect(find('a b', ' ')).toEqual([]);
    expect(find('', 'a')).toEqual([]);
  });

  it('skips what the note does not show', () => {
    expect(find('see [[doc:attention.pdf#p4]]', 'doc')).toEqual([]);
    expect(find('see [[doc:attention.pdf#p4]]', 'attention')).toEqual(['attention']);
    expect(find('see [[Attention|the paper]]', 'attention')).toEqual([]);
    expect(find('see [[Attention|the paper]]', 'paper')).toEqual(['paper']);
    expect(find('[site](https://site.org) ', 'site')).toEqual(['site']);
    expect(find(quote, 'attention')).toEqual(['attention']);
  });
});

describe('findToReplace', () => {
  it('ignores case but not accents', () => {
    expect(replaceable('ma mà mã Ma', 'ma')).toEqual(['ma', 'Ma']);
    expect(replaceable('Chú ý, chu y', 'chú ý')).toEqual(['Chú ý']);
  });

  it('takes the query as it is typed', () => {
    expect(replaceable('self-attention selfattention', 'selfattention')).toEqual(['selfattention']);
    expect(replaceable('a.b axb', 'a.b')).toEqual(['a.b']);
    expect(replaceable('a  b a b', 'a b')).toEqual(['a b']);
  });

  it('sees letters written with separate accents as the same letters', () => {
    const text = 'mà ma'.normalize('NFD');
    expect(replaceable(text, 'mà')).toEqual(['mà'.normalize('NFD')]);
    expect(findToReplace(text, 'ma')).toEqual([{ from: 4, to: 6 }]);
  });

  it('never cuts a letter that grows in lower case', () => {
    expect(replaceable('İx ix', 'i')).toEqual(['i']);
  });

  it('leaves links and quotes alone', () => {
    expect(replaceable('[[attention]] [[Attention|attention]] attention', 'attention')).toEqual(['attention', 'attention']);
    expect(findToReplace('[[attention]] attention', 'attention')).toEqual([{ from: 14, to: 23 }]);
    expect(replaceable('[site](https://site.org)', 'site')).toEqual(['site']);
    expect(findToReplace(`${quote}\nattention`, 'attention')).toEqual([{ from: quote.length + 1, to: quote.length + 10 }]);
  });
});

describe('nextMatch', () => {
  const found = [{ from: 5, to: 8 }, { from: 20, to: 23 }];
  it('is the first one at or after a place, wrapping', () => {
    expect(nextMatch(found, 0)).toBe(0);
    expect(nextMatch(found, 5)).toBe(0);
    expect(nextMatch(found, 6)).toBe(1);
    expect(nextMatch(found, 21)).toBe(0);
    expect(nextMatch([], 3)).toBe(-1);
  });
});

describe('in a table', () => {
  const table = 'top\n\n| Model | a \\| b |\n| --- | --- |\n| BERT<br>large | [[T5\\|the paper]] |\n';
  const found = (query: string): string[] => findInNote(table, query).map(({ from, to }) => table.slice(from, to));
  const replaced = (query: string): string[] => findToReplace(table, query).map(({ from, to }) => table.slice(from, to));

  it('finds what a cell shows, not the lines of the table', () => {
    expect(found('model')).toEqual(['Model']);
    expect(found('paper')).toEqual(['paper']);
    for (const hidden of ['---', 'br', ' | ', 'T5']) expect(found(hidden)).toEqual([]);
  });

  it('never replaces the lines of the table', () => {
    expect(replaced('bert')).toEqual(['BERT']);
    expect(replaced('paper')).toEqual(['paper']);
    for (const kept of ['-', 'br', '|', 'T5']) expect(replaced(kept)).toEqual([]);
  });
});
