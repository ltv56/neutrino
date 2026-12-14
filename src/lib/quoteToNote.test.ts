import { describe, expect, it } from 'vitest';
import { formatQuoteBlock, parseQuoteLine } from './quoteToNote';

describe('formatQuoteBlock', () => {
  it('formats quote with doc page and highlight anchor link', () => {
    expect(
      formatQuoteBlock('  Attention is\nall you need  ', 'Attention Paper', 3, 'hl-42')
    ).toBe('> "Attention is all you need" — ![[doc:Attention Paper#p3@hl-42]]');
  });

  it('sanitizes brackets and pipes in document title so wikilink stays valid', () => {
    expect(
      formatQuoteBlock('Key result', 'Paper [2025]|v2', 1, 'id_1')
    ).toBe('> "Key result" — ![[doc:Paper 2025v2#p1@id_1]]');
  });
});

describe('parseQuoteLine', () => {
  it('reads back a line written by formatQuoteBlock, keeping brackets and quotes in the text', () => {
    const line = formatQuoteBlock('the [CLS] token is "special"', 'BERT', 3, 'hl-1');
    expect(parseQuoteLine(line)).toEqual({
      text: 'the [CLS] token is "special"',
      embed: { title: 'BERT', page: 3, highlightId: 'hl-1' },
    });
  });

  it('leaves ordinary quotes and static links alone', () => {
    expect(parseQuoteLine('> "a" — [[doc:BERT#p3@hl-1]]')).toBeNull();
    expect(parseQuoteLine('> just a quote')).toBeNull();
    expect(parseQuoteLine('> "a" — ![[doc:BERT#p3@hl-1]] and my remark')).toBeNull();
  });
});
