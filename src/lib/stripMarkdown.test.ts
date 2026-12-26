import { describe, expect, it } from 'vitest';
import { stripMarkdown } from './stripMarkdown';

describe('stripMarkdown', () => {
  it('removes emphasis, strikethrough and inline code markers', () => {
    expect(stripMarkdown('Cost is **O(n²)**, *really* ~~not~~ `cheap`')).toBe('Cost is O(n²), really not cheap');
  });

  it('keeps link text and drops the url', () => {
    expect(stripMarkdown('see [the paper](https://x.org/a) now')).toBe('see the paper now');
  });

  it('shows wiki links by their alias or target', () => {
    expect(stripMarkdown('See [[Masked LM]] and [[note:BERT|the BERT note]]')).toBe('See Masked LM and the BERT note');
  });

  it('drops the page anchor from wiki link targets', () => {
    expect(stripMarkdown('From [[Attention Is All You Need#page=4]] and [[doc:BERT#page=2|BERT]]')).toBe(
      'From Attention Is All You Need and BERT'
    );
  });

  it('drops heading, quote and list markers and joins lines', () => {
    expect(stripMarkdown('## Title\n> quoted\n- item one\n1. item two\n- [ ] todo')).toBe('Title quoted item one item two todo');
  });

  it('drops images and fence lines', () => {
    expect(stripMarkdown('a ![alt](p.png) b\n```ts\ncode\n```')).toBe('a b code');
  });

  it('leaves plain text and snake_case words alone', () => {
    expect(stripMarkdown('plain snake_case_word 2*3')).toBe('plain snake_case_word 2*3');
  });

  it('strips truncated unclosed wikilink brackets from snippets', () => {
    expect(stripMarkdown('See [[doc:Attention Is All...')).toBe('See Attention Is All...');
    expect(stripMarkdown('Links to [[note:Research...')).toBe('Links to Research...');
  });

  it('keeps the words of a table without its lines', () => {
    expect(stripMarkdown('Top\n| Model | Note |\n| :-- | --: |\n| **T5** | [[Paper\\|this one]]<br>x \\| y |\nEnd')).toBe(
      'Top Model Note T5 this one x | y End'
    );
    expect(stripMarkdown('| a | b |\n| --- | -...')).toBe('a b');
    expect(stripMarkdown('either a | b')).toBe('either a | b');
  });

  it('keeps a formula as it is written, without its signs', () => {
    expect(stripMarkdown('Take $x^*$ and $y^*$, **bold $a_1*b$**, for $5')).toBe('Take x^* and y^*, bold a_1*b, for $5');
    expect(stripMarkdown('Loss:\n$$\n- a\n+ [[1]]\n$$\nend')).toBe('Loss: - a + [[1]] end');
  });

  it('leaves diagrams out, also one a snippet cuts short', () => {
    expect(stripMarkdown('Before\n```mermaid\nflowchart LR\n  A[x] --> B\n```\nafter')).toBe('Before after');
    expect(stripMarkdown('Before\n```mermaid\nflowchart LR\n  A[x] --...')).toBe('Before');
    expect(stripMarkdown('```js\nmermaid\n```')).toBe('mermaid');
  });
});
