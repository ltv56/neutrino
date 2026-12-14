import { describe, expect, it } from 'vitest';
import { formatQuoteBlock } from './quoteToNote';

describe('formatQuoteBlock', () => {
  it('formats quote with doc page and highlight anchor link', () => {
    expect(
      formatQuoteBlock('  Attention is\nall you need  ', 'Attention Paper', 3, 'hl-42')
    ).toBe('> "Attention is all you need" — [[doc:Attention Paper#p3@hl-42]]');
  });

  it('sanitizes brackets and pipes in document title so wikilink stays valid', () => {
    expect(
      formatQuoteBlock('Key result', 'Paper [2025]|v2', 1, 'id_1')
    ).toBe('> "Key result" — [[doc:Paper 2025v2#p1@id_1]]');
  });
});
