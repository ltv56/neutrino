import { describe, expect, it } from 'vitest';
import { findMath } from './markdownMath';

const found = (text: string): string[] => findMath(text).map(({ from, to }) => text.slice(from, to));
const tex = (text: string): string[] => findMath(text).map((math) => math.tex);

describe('findMath', () => {
  it('finds formulas in a line', () => {
    expect(findMath('So $E = mc^2$ holds')).toEqual([{ from: 3, to: 13, tex: 'E = mc^2', isDisplay: false, isBlock: false }]);
    expect(tex('$a$ and $b$, $c$-th, $n$th')).toEqual(['a', 'b', 'c', 'n']);
    expect(tex('$a$$b$')).toEqual(['a', 'b']);
  });

  it('leaves prices and lone signs as text', () => {
    for (const text of ['$20,000 and $30,000', 'from $5-$10', 'costs $5', 'US$ and A$ too', '$ x $', '$x $', '$$', '$$$$', '$$ $$', 'a $ b']) {
      expect(findMath(text)).toEqual([]);
    }
    expect(tex('pay $5 or $6, where $x$ is')).toEqual(['x']);
  });

  it('reads an escaped sign as a sign', () => {
    expect(findMath('\\$a$ b')).toEqual([]);
    expect(tex('$a \\$ b$')).toEqual(['a \\$ b']);
    expect(tex('$a \\\\$ b')).toEqual(['a \\\\']);
  });

  it('keeps a formula with single signs on one line', () => {
    expect(findMath('$a\nb$')).toEqual([]);
    expect(findMath('$a\\\nb$')).toEqual([]);
  });

  it('finds a block and takes its whole lines', () => {
    const text = 'Above\n  $$\n\\frac{a}{b}\n$$  \nBelow';
    expect(findMath(text)).toEqual([{ from: 6, to: text.indexOf('\nBelow'), tex: '\\frac{a}{b}', isDisplay: true, isBlock: true }]);
    expect(findMath('$$x$$')[0]).toMatchObject({ tex: 'x', isBlock: true });
  });

  it('draws $$ between words in place', () => {
    expect(findMath('so $$x$$ is')).toEqual([{ from: 3, to: 8, tex: 'x', isDisplay: true, isBlock: false }]);
    expect(findMath('- $$x$$')[0]).toMatchObject({ from: 2, isBlock: false });
  });

  it('ends an open block at an empty line, so it cannot swallow the note', () => {
    expect(found('$$\na\n\ntext $b$\n\n$$\nc\n$$')).toEqual(['$b$', '$$\nc\n$$']);
    expect(found('$$\na\n   \nb\n$$')).toEqual([]);
  });

  it('does not run into or out of a part that is set apart', () => {
    const text = 'Prices in $$:\n| $$ |\n$x$ and $$';
    const from = text.indexOf('|');
    expect(findMath(text, [{ from, to: text.indexOf('\n$x$') }]).map((math) => math.tex)).toEqual(['x']);
  });

  it('drops the marks of a quote around a block', () => {
    expect(tex('> $$\n> a\n> b\n> $$')).toEqual(['a\nb']);
    expect(tex('$$\na\n> b\n$$')).toEqual(['a\n> b']);
  });

  it('skips code, wiki links and addresses', () => {
    expect(findMath('`$a$` and ``$b` $c$``')).toEqual([]);
    expect(findMath('```\n$a$\n\n$$\nb\n$$\n```')).toEqual([]);
    expect(findMath('[[Cost $a$ note]] [x](http://a.b/$c$)')).toEqual([]);
    expect(tex('a ` lone tick, $x$')).toEqual(['x']);
    expect(tex('```\n$a$\n```\n$b$')).toEqual(['b']);
  });

  it('does not slow down on signs that never close', () => {
    const started = performance.now();
    findMath('$$ a `'.repeat(20_000) + '$x '.repeat(20_000));
    expect(performance.now() - started).toBeLessThan(500);
  });
});
