import { describe, expect, it } from 'vitest';
import { toExportMarkdown } from './exportMarkdown';

describe('toExportMarkdown', () => {
  it('turns a quote card into a plain quote with its source', () => {
    expect(toExportMarkdown('> "Key result" — ![[doc:BERT#p3@hl-1]]')).toBe('> "Key result" — BERT, p. 3');
  });

  it('turns an inline quote embed into its source', () => {
    expect(toExportMarkdown('See ![[doc:BERT#p3@hl-1]] here')).toBe('See BERT, p. 3 here');
  });

  it('keeps wiki links and other embeds', () => {
    const text = '[[Other note]] [[doc:BERT#p3]] ![[doc:BERT]] ![[image.png]]';
    expect(toExportMarkdown(text)).toBe(text);
  });

  it.each([
    ['a longer fence holding a shorter one', ['````', '```', 'CARD', '````']],
    ['an info string inside an open fence', ['```', '```js', 'CARD', '```']],
  ])('stays inside %s', (_, lines) => {
    const text = lines.join('\n').replace('CARD', '![[doc:BERT#p3@hl-1]]');
    expect(toExportMarkdown(text)).toBe(text);
  });

  it('does not open a fence for an inline code span', () => {
    expect(toExportMarkdown('```x``` text\n![[doc:BERT#p3@hl-1]]')).toBe('```x``` text\nBERT, p. 3');
  });

  it('leaves fenced code alone and resumes after it', () => {
    const card = '> "q" — ![[doc:BERT#p3@hl-1]]';
    expect(toExportMarkdown(['```', card, '```', card].join('\n'))).toBe(
      ['```', card, '```', '> "q" — BERT, p. 3'].join('\n')
    );
  });

  it('keeps formulas as they are', () => {
    const text = 'So $x^*$\n\n$$\n\\frac{a}{b}\n$$';
    expect(toExportMarkdown(text)).toBe(text);
  });

  it('keeps diagrams as they are written', () => {
    const text = '```mermaid\nflowchart LR\n  A[[x]] --> B["![[doc:Paper#p1]]"]\n```';
    expect(toExportMarkdown(text)).toBe(text);
  });
});
