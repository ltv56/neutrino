import { describe, expect, it } from 'vitest';
import { noteLinkService } from '@/services/noteLink';
import { parseQuoteEmbed, readWikiLink, splitPageSuffix, splitAlias, wikiLinkAt } from './wikilink';

describe('splitPageSuffix', () => {
  it('splits #N, #pN, and #page=N suffixes', () => {
    expect(splitPageSuffix('Paper#5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
    expect(splitPageSuffix('Paper#p5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
    expect(splitPageSuffix('Paper#page=5')).toEqual({ title: 'Paper', page: 5, highlightId: null });
  });

  it('splits optional @highlightId anchor suffix', () => {
    expect(splitPageSuffix('Paper#p3@hl_123-abc')).toEqual({
      title: 'Paper',
      page: 3,
      highlightId: 'hl_123-abc',
    });
    expect(splitPageSuffix('Paper#3@550e8400-e29b-41d4-a716-446655440000')).toEqual({
      title: 'Paper',
      page: 3,
      highlightId: '550e8400-e29b-41d4-a716-446655440000',
    });
  });

  it('leaves plain titles untouched', () => {
    expect(splitPageSuffix('Paper')).toEqual({ title: 'Paper', page: null, highlightId: null });
    expect(splitPageSuffix('Paper.pdf')).toEqual({ title: 'Paper.pdf', page: null, highlightId: null });
  });

  it('only strips a trailing page suffix when the title contains #', () => {
    expect(splitPageSuffix('C#notes#12')).toEqual({ title: 'C#notes', page: 12, highlightId: null });
  });

  it('ignores non-numeric fragments', () => {
    expect(splitPageSuffix('Paper#intro')).toEqual({ title: 'Paper#intro', page: null, highlightId: null });
    expect(splitPageSuffix('Paper#page=x')).toEqual({ title: 'Paper#page=x', page: null, highlightId: null });
  });

  it('does not treat a bare #N as an empty title', () => {
    expect(splitPageSuffix('#5')).toEqual({ title: '#5', page: null, highlightId: null });
  });
});

describe('readWikiLink', () => {
  it('takes any name as a note first', () => {
    expect(readWikiLink('Ideas')).toEqual({ isDocument: false, title: 'Ideas', page: null, highlightId: null });
    expect(readWikiLink('note:Ideas.md')).toEqual({ isDocument: false, title: 'Ideas', page: null, highlightId: null });
  });

  it('knows a document by its prefix or extension', () => {
    expect(readWikiLink('doc:Paper#p3@hl-1|the claim')).toEqual({ isDocument: true, title: 'Paper', page: 3, highlightId: 'hl-1' });
    expect(readWikiLink('paper.pdf')).toEqual({ isDocument: true, title: 'paper.pdf', page: null, highlightId: null });
  });
});

describe('wikiLinkAt', () => {
  const line = 'see [[one]][[two|2]] end';

  it('finds the link a place is in, also between two that touch', () => {
    expect(wikiLinkAt(line, 4)).toBe('one');
    expect(wikiLinkAt(line, 10)).toBe('one');
    expect(wikiLinkAt(line, 11)).toBe('two|2');
  });

  it('is null outside of a link', () => {
    expect(wikiLinkAt(line, 2)).toBeNull();
    expect(wikiLinkAt(line, 20)).toBeNull();
  });
});

describe('parseQuoteEmbed', () => {
  it('reads a highlight embed', () => {
    expect(parseQuoteEmbed('doc:Paper#p3@hl-1')).toEqual({ title: 'Paper', page: 3, highlightId: 'hl-1' });
  });

  it('ignores embeds that do not point at a highlight', () => {
    expect(parseQuoteEmbed('doc:Paper#p3')).toBeNull();
    expect(parseQuoteEmbed('note:Paper#p3@hl-1')).toBeNull();
    expect(parseQuoteEmbed('image.png')).toBeNull();
  });
});

describe('splitAlias', () => {
  it('splits the target from the text shown', () => {
    expect(splitAlias('T5')).toEqual({ target: 'T5', alias: null });
    expect(splitAlias('T5|the paper')).toEqual({ target: 'T5', alias: 'the paper' });
    expect(splitAlias('doc:T5#p3\\|the paper')).toEqual({ target: 'doc:T5#p3', alias: 'the paper' });
  });
});

describe('parseLinks', () => {
  it('reads the target of a link in a table', () => {
    const links = noteLinkService.parseLinks('| [[T5\\|the paper]] | [[doc:bert#p3\\|here]] |');
    expect(links.map(({ text, page }) => [text, page])).toEqual([['T5', undefined], ['bert', 3]]);
  });
});
