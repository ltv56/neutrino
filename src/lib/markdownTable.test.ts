import { describe, expect, it } from 'vitest';
import { cellParts, findTables, type CellPart } from './markdownTable';

const cellsOf = (text: string): string[][][] =>
  findTables(text).map(({ rows }) => rows.map((row) => row.map(({ from, to }) => text.slice(from, to))));

describe('findTables', () => {
  it('reads the cells and where the table is', () => {
    const text = 'Before\n| Model | Year |\n| --- | ---: |\n| BERT | 2018 |\n\nAfter';
    const [table] = findTables(text);
    expect(cellsOf(text)).toEqual([[['Model', 'Year'], ['BERT', '2018']]]);
    expect(text.slice(table.from, table.to)).toBe('| Model | Year |\n| --- | ---: |\n| BERT | 2018 |');
    expect(table.align).toEqual([null, 'right']);
  });

  it('reads every alignment and rows without outer pipes', () => {
    const text = 'a | b | c | d\n:-- | :-: | --: | -\n1 | 2 | 3 | 4';
    expect(findTables(text)[0].align).toEqual(['left', 'center', 'right', null]);
    expect(cellsOf(text)[0][1]).toEqual(['1', '2', '3', '4']);
  });

  it('gives an empty cell a place between its pipes', () => {
    const text = '| a | b |\n|---|---|\n|   ||';
    const [first, second] = findTables(text)[0].rows[1];
    expect([first.from, first.to]).toEqual([text.lastIndexOf('|   |') + 2, text.lastIndexOf('|   |') + 2]);
    expect([second.from, second.to]).toEqual([text.length - 1, text.length - 1]);
  });

  it('fills a short row and drops what is past the last column', () => {
    const text = '| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |';
    expect(cellsOf(text)[0].slice(1)).toEqual([['1', ''], ['1', '2']]);
  });

  it('keeps an escaped pipe in its cell', () => {
    expect(cellsOf('| a | b |\n| - | - |\n| x \\| y | [[T5\\|the paper]] |')[0][1]).toEqual(['x \\| y', '[[T5\\|the paper]]']);
  });

  it('ends at the first line without a pipe', () => {
    expect(cellsOf('| a |\n| - |\n| 1 |\ntext below')[0]).toEqual([['a'], ['1']]);
    expect(cellsOf('| a |\n| - |\n\n| 1 |')[0]).toEqual([['a']]);
  });

  it('finds several tables and skips code', () => {
    const table = '| a |\n| - |\n| 1 |';
    expect(findTables(`${table}\n\n${table}`)).toHaveLength(2);
    expect(findTables(`\`\`\`md\n${table}\n\`\`\``)).toEqual([]);
    expect(findTables(`~~~\n\`\`\`\n${table}\n~~~\n${table}`)).toHaveLength(1);
    expect(findTables(`    | a |\n    | - |`)).toEqual([]);
  });

  it('is not fooled by headings, rules and rows that do not match', () => {
    expect(findTables('Title\n---\ntext')).toEqual([]);
    expect(findTables('| a | b |\n| - |')).toEqual([]);
    expect(findTables('| a | b |\nno rule')).toEqual([]);
    expect(findTables('')).toEqual([]);
  });

  it('stays quick on a long note', () => {
    const row = `| ${'x'.repeat(40)} | ${'\\|'.repeat(20)} |\n`;
    const text = `| a | b |\n| - | - |\n${row.repeat(5000)}`;
    const start = performance.now();
    expect(findTables(text)[0].rows).toHaveLength(5001);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

const plain = (text: string): CellPart => ({ text, marks: [] });

describe('cellParts', () => {
  it('reads marks and leaves their signs out', () => {
    expect(cellParts('a **b** *c* ~~d~~ `e`')).toEqual([
      plain('a '),
      { text: 'b', marks: ['strong'] },
      plain(' '),
      { text: 'c', marks: ['em'] },
      plain(' '),
      { text: 'd', marks: ['strike'] },
      plain(' '),
      { text: 'e', marks: ['code'] },
    ]);
  });

  it('nests marks', () => {
    expect(cellParts('**a *b***')).toEqual([
      { text: 'a ', marks: ['strong'] },
      { text: 'b', marks: ['strong', 'em'] },
    ]);
  });

  it('names a wiki link the way the note does', () => {
    expect(cellParts('see [[doc:bert#p3]] and [[T5\\|the paper]]')).toEqual([
      plain('see '),
      { text: 'bert · p.3', marks: [], wikiLink: 'doc:bert#p3' },
      plain(' and '),
      { text: 'the paper', marks: [], wikiLink: 'T5|the paper' },
    ]);
  });

  it('shows the text of a web link, line breaks and escaped signs', () => {
    expect(cellParts('[site](https://x.org/a_b)<br>x \\| y \\*')).toEqual([
      { text: 'site', marks: ['link'] },
      { text: '\n', marks: [] },
      plain('x | y *'),
    ]);
  });

  it('takes no block syntax and no other HTML', () => {
    expect(cellParts('# a')).toEqual([plain('# a')]);
    expect(cellParts('- a')).toEqual([plain('- a')]);
    expect(cellParts('<b>a</b>')).toEqual([plain('<b>a</b>')]);
    expect(cellParts('')).toEqual([]);
  });

  it('keeps its place after an emoji', () => {
    expect(cellParts('😀 **b** 😀')).toEqual([plain('😀 '), { text: 'b', marks: ['strong'] }, plain(' 😀')]);
  });

  it('leaves a link inside code alone', () => {
    expect(cellParts('`[[a]]`')).toEqual([{ text: '[[a]]', marks: ['code'] }]);
  });
});
