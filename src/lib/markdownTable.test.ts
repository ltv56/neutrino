import { describe, expect, it } from 'vitest';
import { cellChange, cellParts, decodeCell, editTable, encodeCell, escapeCell, findTables, smallestChange, type CellPart, type TableAction } from './markdownTable';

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

  it('marks what a search found, past an escaped pipe and signs', () => {
    const cell = 'x \\| **bold** end';
    const at = (word: string, isActive: boolean): { from: number; to: number; isActive: boolean } => ({
      from: cell.indexOf(word),
      to: cell.indexOf(word) + word.length,
      isActive,
    });
    expect(cellParts(cell, [at('old', true), at('end', false)])).toEqual([
      plain('x | '),
      { text: 'b', marks: ['strong'] },
      { text: 'old', marks: ['strong'], found: 'active' },
      plain(' '),
      { text: 'end', marks: [], found: 'match' },
    ]);
  });

  it('marks a whole link when the match is in it', () => {
    const cell = '[[T5\\|the paper]]';
    expect(cellParts(cell, [{ from: 11, to: 16, isActive: false }])).toEqual([
      { text: 'the paper', marks: [], wikiLink: 'T5|the paper', found: 'match' },
    ]);
  });

  it('keeps its place after an emoji', () => {
    expect(cellParts('😀 **b** 😀')).toEqual([plain('😀 '), { text: 'b', marks: ['strong'] }, plain(' 😀')]);
  });

  it('leaves a link inside code alone', () => {
    expect(cellParts('`[[a]]`')).toEqual([{ text: '[[a]]', marks: ['code'] }]);
  });
});

describe('encodeCell', () => {
  it('keeps pipes and line breaks inside the cell', () => {
    expect(encodeCell(' a|b\nc ')).toBe('a\\|b<br>c');
    expect(decodeCell('a\\|b<br>c<br/>d')).toBe('a|b\nc\nd');
  });

  it('never lets a backslash free a pipe', () => {
    for (const typed of ['a\\|b', 'a\\\\|b', '|', '\\', '\\|\\|']) {
      const row = `| ${encodeCell(typed)} | z |`;
      const [table] = findTables(`| a | b |\n| - | - |\n${row}`);
      expect(table.rows[1].map(({ from, to }) => `| a | b |\n| - | - |\n${row}`.slice(from, to))[1]).toBe('z');
    }
  });
});

describe('cellChange', () => {
  const edit = (text: string, row: number, column: number, value: string): string => {
    const change = cellChange(text, findTables(text)[0], row, column, value);
    if (!change) return text;
    const next = text.slice(0, change.from) + change.insert + text.slice(change.to);
    if (value.trim()) expect(next.slice(change.start).startsWith(encodeCell(value))).toBe(true);
    return next;
  };
  const head = '| a | b |\n| - | - |\n';

  it('touches only the letters that differ', () => {
    const text = `${head}| tieng | x |`;
    expect(cellChange(text, findTables(text)[0], 1, 0, 'tiếng')).toMatchObject({ from: text.indexOf('eng'), to: text.indexOf('eng') + 1, insert: 'ế' });
    expect(cellChange(text, findTables(text)[0], 1, 0, 'tieng ')).toBeNull();
  });

  it('writes empty, tight and cleared cells', () => {
    expect(edit(`${head}|  | x |`, 1, 0, 'n')).toBe(`${head}| n | x |`);
    expect(edit(`${head}||x|`, 1, 0, 'n')).toBe(`${head}|n|x|`);
    expect(edit(`${head}| n | x |`, 1, 0, '')).toBe(`${head}|  | x |`);
    expect(edit(`${head}|n|x|`, 1, 0, 'n\\')).toBe(`${head}|n\\ |x|`);
  });

  it('writes a header', () => {
    expect(edit(`${head}| 1 | 2 |`, 0, 1, 'b|c')).toBe('| a | b\\|c |\n| - | - |\n| 1 | 2 |');
  });

  it('adds the cells a short row leaves out', () => {
    const three = '| a | b | c |\n| - | - | - |\n';
    expect(edit(`${three}| 1 |`, 1, 1, 'n')).toBe(`${three}| 1 | n |`);
    expect(edit(`${three}| 1 |`, 1, 2, 'n')).toBe(`${three}| 1 |  | n |`);
    expect(edit(`${three}|1`, 1, 2, 'n')).toBe(`${three}|1 |  | n`);
    expect(edit(`${three}| 1 |`, 1, 2, '')).toBe(`${three}| 1 |`);
  });

  it('keeps the columns of a row without outer pipes', () => {
    const bare = 'a | b\n- | -\n1 | 2';
    const cells = (text: string): string[] => cellsOf(text)[0][1];
    expect(cells(edit(bare, 1, 0, ''))).toEqual(['', '2']);
    expect(cells(edit(bare, 1, 0, '> q'))).toEqual(['> q', '2']);
    expect(cells(edit(bare, 1, 1, ''))).toEqual(['1', '']);
    expect(cells(edit(edit(bare, 1, 1, ''), 1, 1, 'n'))).toEqual(['1', 'n']);
  });
});

describe('editTable', () => {
  const source = '|a|b|\n|:-|-:|\n|1|x \\| y|\n| 2 |';
  const after = (action: TableAction, row: number, column: number, text = source): [string[][], number, number] | null => {
    const next = editTable(text, action, { row, column });
    return next && [cellsOf(next.text)[0], next.row, next.column];
  };

  it('puts a row above or below and leaves the other lines alone', () => {
    expect(editTable(source, 'rowAbove', { row: 1, column: 1 })).toEqual({ text: '|a|b|\n|:-|-:|\n|  |  |\n|1|x \\| y|\n| 2 |', row: 1, column: 1 });
    expect(editTable(source, 'rowBelow', { row: 2, column: 0 })).toEqual({ text: `${source}\n|  |  |`, row: 3, column: 0 });
    expect(editTable(source, 'rowBelow', { row: 0, column: 0 })?.text).toBe('|a|b|\n|:-|-:|\n|  |  |\n|1|x \\| y|\n| 2 |');
    expect(after('rowAbove', 0, 0)).toBeNull();
  });

  it('deletes a row but never the header', () => {
    expect(after('deleteRow', 2, 1)).toEqual([[['a', 'b'], ['1', 'x \\| y']], 1, 1]);
    expect(after('deleteRow', 0, 0)).toBeNull();
    expect(after('deleteRow', 1, 0, '| a |\n| - |\n| 1 |')).toEqual([[['a']], 0, 0]);
  });

  it('adds and deletes a column in every row, short ones too', () => {
    expect(after('columnLeft', 1, 1)).toEqual([[['a', '', 'b'], ['1', '', 'x \\| y'], ['2', '', '']], 1, 1]);
    expect(after('columnRight', 0, 1)).toEqual([[['a', 'b', ''], ['1', 'x \\| y', ''], ['2', '', '']], 0, 2]);
    expect(after('deleteColumn', 1, 1)).toEqual([[['a'], ['1'], ['2']], 1, 0]);
    expect(after('deleteColumn', 0, 0, '| a |\n| - |')).toBeNull();
    const aligned = editTable(source, 'columnLeft', { row: 0, column: 1 })!.text;
    expect(findTables(aligned)[0].align).toEqual(['left', null, 'right']);
  });

  it('aligns a column by its rule alone', () => {
    const text = editTable(source, 'alignCenter', { row: 1, column: 0 })!.text;
    expect(text).toBe('|a|b|\n|:-:|-:|\n|1|x \\| y|\n| 2 |');
    expect(findTables(editTable(text, 'alignLeft', { row: 1, column: 0 })!.text)[0].align).toEqual([null, 'right']);
    expect(findTables(editTable(text, 'alignRight', { row: 1, column: 0 })!.text)[0].align).toEqual(['right', 'right']);
  });
});

describe('smallestChange', () => {
  it('leaves out what both share', () => {
    expect(smallestChange('abcabc', 'abcXabc')).toEqual({ from: 3, to: 3, insert: 'X' });
    expect(smallestChange('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
    expect(smallestChange('same', 'same')).toBeNull();
  });
});

describe('escapeCell', () => {
  it('keeps typed text inside its cell, spaces too', () => {
    expect(escapeCell(' a|b ')).toBe(' a\\|b ');
    expect(escapeCell('a\\|b')).toBe('a\\|b');
  });
});

describe('formulas in a cell', () => {
  it('keep the bars of a norm, which a cell cannot hold as typed', () => {
    expect(encodeCell('$\\|x\\|$ or \\| b')).toBe('$\\Vert x\\Vert$ or \\| b');
    expect(encodeCell('$|x| \\\\ y$')).toBe('$\\|x\\| \\\\ y$');
    expect(cellParts(encodeCell('$\\|x\\|$'))).toMatchObject([{ math: { tex: '\\Vert x\\Vert' } }]);
  });

  it('are parts of their own', () => {
    expect(cellParts('size $d_k$ of *a*')).toEqual([
      { text: 'size ', marks: [] },
      { text: '$d_k$', marks: [], math: { tex: 'd_k', isDisplay: false } },
      { text: ' of ', marks: [] },
      { text: 'a', marks: ['em'] },
    ]);
  });

  it('read pipes and line breaks as typed', () => {
    expect(cellParts('$\\|x\\|$')).toMatchObject([{ math: { tex: '|x|' } }]);
    expect(cellParts('$$<br>x<br>$$')).toMatchObject([{ math: { tex: 'x', isDisplay: true } }]);
    expect(cellParts('$a<br>b$').some((part) => part.math)).toBe(false);
  });

  it('stay text in code and links, and leave prices alone', () => {
    for (const cell of ['`$a$`', '[[Cost $a$]]', '$5 or $6']) expect(cellParts(cell).some((part) => part.math)).toBe(false);
  });

  it('are marked whole by a search', () => {
    expect(cellParts('$alpha$', [{ from: 1, to: 3, isActive: true }])).toMatchObject([{ text: '$alpha$', found: 'active' }]);
  });
});
