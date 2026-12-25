import { describe, it, expect } from 'vitest';
import { planRenameRewrites, rewriteWikiLinksOnRename } from './wikilinkRename';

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

  it('renames a link in a table, where the pipe is escaped', () => {
    const res = rewriteWikiLinksOnRename('| [[Old\\|alias]] | [[Old#s\\|b]] |', 'Old', 'New');
    expect(res).toEqual({ content: '| [[New\\|alias]] | [[New#s\\|b]] |', count: 2 });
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

describe('planRenameRewrites', () => {
  const notes = [
    { id: 'idea-a', session_id: 'A', title: 'Idea renamed', content: 'self [[Idea]]' },
    { id: 'ref-a', session_id: 'A', title: 'Ref A', content: 'see [[Idea]]' },
    { id: 'ref-b', session_id: 'B', title: 'Ref B', content: 'see [[Idea]]' },
    { id: 'plain', session_id: 'A', title: 'Plain', content: 'no links' },
  ];

  it('only rewrites notes in the renamed note session', () => {
    const plan = planRenameRewrites(notes, 'A', 'Idea', 'Idea renamed');
    expect(plan.map((p) => p.id)).toEqual(['idea-a', 'ref-a']);
    expect(plan[1]).toMatchObject({ title: 'Ref A', oldContent: 'see [[Idea]]', newContent: 'see [[Idea renamed]]' });
  });

  it('rewrites nothing when the session is unknown', () => {
    expect(planRenameRewrites(notes, null, 'Idea', 'Idea renamed')).toEqual([]);
  });
});
