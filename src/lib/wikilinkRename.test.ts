import { describe, it, expect } from 'vitest';
import { rewriteWikiLinksOnRename } from './wikilinkRename';

describe('rewriteWikiLinksOnRename', () => {
  it('rewrites plain [[Old]] to [[New]]', () => {
    const res = rewriteWikiLinksOnRename('See [[Old Note]] for details.', 'Old Note', 'New Note');
    expect(res).toEqual({
      content: 'See [[New Note]] for details.',
      count: 1,
    });
  });

  it('preserves |alias and #anchor', () => {
    const input = 'Compare [[Old|my alias]], [[Old#section-1]], and [[Old#sec 2|Custom]].';
    const res = rewriteWikiLinksOnRename(input, 'Old', 'Renamed');
    expect(res).toEqual({
      content: 'Compare [[Renamed|my alias]], [[Renamed#section-1]], and [[Renamed#sec 2|Custom]].',
      count: 3,
    });
  });

  it('preserves note: prefix and .md suffix, and ignores doc: links', () => {
    const input = '[[note:Old]] [[Old.md|Label]] [[doc:Old]] [[doc:Old#page=3]]';
    const res = rewriteWikiLinksOnRename(input, 'Old', 'New');
    expect(res).toEqual({
      content: '[[note:New]] [[New.md|Label]] [[doc:Old]] [[doc:Old#page=3]]',
      count: 2,
    });
  });

  it('matches case-insensitively and ignores partial title matches', () => {
    const input = '[[old note]] and [[Old Note Extended]]';
    const res = rewriteWikiLinksOnRename(input, 'Old Note', 'Fresh Note');
    expect(res).toEqual({
      content: '[[Fresh Note]] and [[Old Note Extended]]',
      count: 1,
    });
  });

  it('skips links inside inline code and fenced code blocks', () => {
    const input = [
      'Real [[Old]] here and `[[Old]]` inline.',
      '```markdown',
      '[[Old]] inside fence',
      '```',
      'After [[Old|after]].',
    ].join('\n');
    const expected = [
      'Real [[New]] here and `[[Old]]` inline.',
      '```markdown',
      '[[Old]] inside fence',
      '```',
      'After [[New|after]].',
    ].join('\n');
    expect(rewriteWikiLinksOnRename(input, 'Old', 'New')).toEqual({
      content: expected,
      count: 2,
    });
  });

  it('returns count 0 when oldTitle equals newTitle or is blank', () => {
    expect(rewriteWikiLinksOnRename('[[Old]]', 'Old', 'Old')).toEqual({
      content: '[[Old]]',
      count: 0,
    });
    expect(rewriteWikiLinksOnRename('[[Old]]', '', 'New')).toEqual({
      content: '[[Old]]',
      count: 0,
    });
  });
});
