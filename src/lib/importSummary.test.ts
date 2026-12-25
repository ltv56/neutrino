import { describe, expect, it } from 'vitest';
import type { ImportReport } from '@/services/imports';
import { importDone, listNames, summarizeImport } from './importSummary';

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  new_sessions: 0,
  new_papers: 0,
  new_notes: 0,
  new_highlights: 0,
  same: 0,
  different_notes: [],
  different_highlights: [],
  in_trash: 0,
  missing_papers: [],
  waiting_highlights: 0,
  ...over,
});

describe('summarizeImport', () => {
  it('says what will be added in one sentence', () => {
    expect(summarizeImport(report({ new_sessions: 1, new_papers: 2, new_notes: 27, new_highlights: 13 })).added).toBe(
      '1 session, 2 papers, 27 notes and 13 highlights will be added.'
    );
    expect(summarizeImport(report({ new_notes: 1 })).added).toBe('1 note will be added.');
    expect(summarizeImport(report()).added).toBeNull();
  });

  it('counts what is left alone, one or many', () => {
    expect(summarizeImport(report({ same: 1, in_trash: 2 })).skipped).toEqual([
      '1 item is already in your library.',
      '2 items are in the Trash and will be skipped.',
    ]);
  });

  it('names a paper once however many of its highlights differ', () => {
    const { different, missingPapers } = summarizeImport(
      report({ different_notes: ['Plan'], different_highlights: ['bert.pdf', 'bert.pdf'], missing_papers: ['peerj.1715', 'a.PDF'] })
    );
    expect(different).toEqual(['Plan', 'Highlights in bert']);
    expect(missingPapers).toEqual(['peerj.1715', 'a']);
  });
});

describe('listNames', () => {
  it('cuts a long list', () => {
    expect(listNames(['a', 'b'])).toBe('a and b');
    expect(listNames(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e and 2 more');
  });
});

describe('importDone', () => {
  it('tells what happened to the items that differ', () => {
    const r = report({ new_notes: 2, different_notes: ['x'], different_highlights: ['y'] });
    expect(importDone(r, 'keep')).toBe('Imported 2 notes');
    expect(importDone(r, 'replace')).toBe('Imported 2 notes. Replaced 2 items');
    expect(importDone(report({ different_notes: ['x'] }), 'both')).toBe('Kept both versions of 1 item');
  });
});
