import { describe, expect, it } from 'vitest';
import { findInPage, firstMatch, foldPage, stepMatch, type FoldedPage, type TextSpan } from './pdfFind';

const page = (...items: Array<string | [string, 'eol']>): FoldedPage =>
  foldPage(items.map((item) => (typeof item === 'string' ? { str: item } : { str: item[0], hasEOL: true })));

const span = (startItem: number, startOffset: number, endItem: number, endOffset: number): TextSpan => ({
  start: { item: startItem, offset: startOffset },
  end: { item: endItem, offset: endOffset },
});

describe('findInPage', () => {
  it('finds every match, whatever the case', () => {
    expect(findInPage(page('Attention is attention'), 'ATTENTION')).toEqual([span(0, 0, 0, 9), span(0, 13, 0, 22)]);
  });

  it('ignores Vietnamese marks on both sides, đ included', () => {
    expect(findInPage(page('Độ chính xác'), 'do chinh')).toEqual([span(0, 0, 0, 8)]);
    expect(findInPage(page('do luong'), 'đo lường')).toEqual([span(0, 0, 0, 8)]);
  });

  it('points at the original text when letters come with separate marks', () => {
    const text = 'a\u0301b xa\u0301c'; // á and á written as letter + mark
    expect(findInPage(page(text), 'xac')).toEqual([span(0, 4, 0, 8)]);
    expect(findInPage(page(text), 'xa')).toEqual([span(0, 4, 0, 7)]);
  });

  it('spans several items', () => {
    expect(findInPage(page('self-', 'atten', 'tion layer'), 'attention')).toEqual([span(1, 0, 2, 4)]);
  });

  it('reads a line break as one space', () => {
    expect(findInPage(page(['neural', 'eol'], 'network'), 'neural network')).toEqual([span(0, 0, 1, 7)]);
    expect(findInPage(page(['neural ', 'eol'], ' network'), 'neural network')).toEqual([span(0, 0, 1, 8)]);
  });

  it('joins a word hyphenated across lines, also when the break is its own item', () => {
    expect(findInPage(page(['transfor-', 'eol'], 'mer'), 'transformer')).toEqual([span(0, 0, 1, 3)]);
    expect(findInPage(page('transfor-', ['', 'eol'], 'mer'), 'transformer')).toEqual([span(0, 0, 2, 3)]);
  });

  it('keeps a hyphen inside a line and a dash that stands alone', () => {
    expect(findInPage(page('self-attention'), 'self-attention')).toHaveLength(1);
    expect(findInPage(page(['a -', 'eol'], 'b'), 'a - b')).toHaveLength(1);
  });

  it('finds a compound broken at its own hyphen, and with or without it', () => {
    expect(findInPage(page(['self-', 'eol'], 'attention'), 'self-attention')).toEqual([span(0, 0, 1, 9)]);
    expect(findInPage(page('GPT-3 and GPT3'), 'gpt-3')).toHaveLength(2);
  });

  it('keeps matching while a hyphenated query is being typed', () => {
    expect(findInPage(page('state-of-the-art'), 'state-')).toEqual([span(0, 0, 0, 5)]);
  });

  it('keeps the hyphen in number ranges', () => {
    expect(findInPage(page('pages 10-20'), '1020')).toEqual([]);
    expect(findInPage(page('pages 10-20'), '10-20')).toHaveLength(1);
  });

  it('matches typographic quotes and dashes with typed ones', () => {
    expect(findInPage(page('the model’s “best”'), `model's "best"`)).toHaveLength(1);
    expect(findInPage(page('self‐attention'), 'self-attention')).toHaveLength(1);
  });

  it('stays in step after characters outside the basic plane', () => {
    expect(findInPage(page('𝑥 + 𝑦 where loss'), 'loss')).toEqual([span(0, 14, 0, 18)]);
  });

  it('finds the tail of a compound typed with its hyphen', () => {
    expect(findInPage(page('transformer-based'), '-based')).toEqual([span(0, 12, 0, 17)]);
  });

  it('skips marked-content items but keeps the item numbers of text items', () => {
    const folded = foldPage([{ type: 'beginMarkedContent' }, { str: 'one' }, { type: 'endMarkedContent' }, { str: ' two' }]);
    expect(findInPage(folded, 'two')).toEqual([span(1, 1, 1, 4)]);
  });

  it('treats the query as plain text', () => {
    expect(findInPage(page('f(x) = a.b'), 'a.b')).toHaveLength(1);
    expect(findInPage(page('f(x) = aXb'), 'a.b')).toHaveLength(0);
    expect(findInPage(page('f(x)'), '(')).toEqual([span(0, 1, 0, 2)]);
  });

  it('finds nothing for an empty or blank query, or an empty page', () => {
    expect(findInPage(page('some text'), '')).toEqual([]);
    expect(findInPage(page('some text'), '   ')).toEqual([]);
    expect(findInPage(page(), 'a')).toEqual([]);
  });

  it('does not overlap matches', () => {
    expect(findInPage(page('aaaa'), 'aa')).toHaveLength(2);
  });
});

describe('firstMatch', () => {
  it('takes the first match from the page being read', () => {
    expect(firstMatch([2, 0, 0, 3], 2)).toEqual({ page: 4, index: 0 });
    expect(firstMatch([2, 1, 0], 2)).toEqual({ page: 2, index: 0 });
  });

  it('wraps to the start of the document', () => {
    expect(firstMatch([2, 0, 0], 3)).toEqual({ page: 1, index: 0 });
  });

  it('waits for a page not searched yet instead of skipping it', () => {
    expect(firstMatch([2, undefined, 4], 2)).toBe('pending');
    expect(firstMatch([undefined, 0, 4], 2)).toEqual({ page: 3, index: 0 });
  });

  it('is null when nothing matches', () => {
    expect(firstMatch([0, 0], 1)).toBeNull();
    expect(firstMatch([], 1)).toBeNull();
  });
});

describe('stepMatch', () => {
  it('moves inside a page, then to the next page with a match', () => {
    expect(stepMatch([2, 0, 1], { page: 1, index: 0 }, 1)).toEqual({ page: 1, index: 1 });
    expect(stepMatch([2, 0, 1], { page: 1, index: 1 }, 1)).toEqual({ page: 3, index: 0 });
    expect(stepMatch([2, 0, 1], { page: 3, index: 0 }, -1)).toEqual({ page: 1, index: 1 });
  });

  it('wraps at both ends', () => {
    expect(stepMatch([2, 0, 1], { page: 3, index: 0 }, 1)).toEqual({ page: 1, index: 0 });
    expect(stepMatch([2, 0, 1], { page: 1, index: 0 }, -1)).toEqual({ page: 3, index: 0 });
  });

  it('stays on the only match', () => {
    expect(stepMatch([0, 1], { page: 2, index: 0 }, 1)).toEqual({ page: 2, index: 0 });
    expect(stepMatch([0, 1], { page: 2, index: 0 }, -1)).toEqual({ page: 2, index: 0 });
  });

  it('waits for a page not searched yet instead of skipping it', () => {
    expect(stepMatch([1, undefined, 1], { page: 1, index: 0 }, 1)).toBe('pending');
    expect(stepMatch([1, undefined, 1], { page: 1, index: 0 }, -1)).toEqual({ page: 3, index: 0 });
  });
});
