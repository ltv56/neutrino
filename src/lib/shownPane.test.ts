import { describe, expect, it } from 'vitest';
import type { Tab } from '@/components/layout/TabBar';
import { paneShowing, paneWith } from './shownPane';

const doc = (id: string): Tab => ({ id: `doc-${id}`, title: id, type: 'document', documentId: id });
const note: Tab = { id: 'note-n', title: 'n', type: 'note', noteId: 'n' };
const pane = (tabs: Tab[], activeId: string) => ({ tabs, activeId });

describe('paneShowing', () => {
  it('finds the pane whose visible tab is the document', () => {
    const left = pane([doc('a')], 'doc-a');
    const right = pane([note], 'note-n');
    expect(paneShowing('a', left, right)).toBe('primary');
    expect(paneShowing('a', right, left)).toBe('secondary');
  });

  it('ignores hidden tabs and a closed split', () => {
    expect(paneShowing('a', pane([doc('a'), note], 'note-n'), undefined)).toBeUndefined();
    expect(paneShowing('a', pane([note], 'note-n'), undefined)).toBeUndefined();
  });
});

describe('paneWith', () => {
  const both = pane([doc('a'), note], 'note-n');

  it('prefers the pane that shows the document, then the focused one, then the other', () => {
    expect(paneWith('a', both, pane([doc('a')], 'doc-a'), 'primary')).toBe('secondary');
    expect(paneWith('a', both, both, 'secondary')).toBe('secondary');
    expect(paneWith('a', both, both, 'primary')).toBe('primary');
    expect(paneWith('a', both, pane([note], 'note-n'), 'secondary')).toBe('primary');
    expect(paneWith('a', pane([note], 'note-n'), both, 'primary')).toBe('secondary');
  });

  it('finds none when no tab has the document or the split is closed', () => {
    expect(paneWith('b', both, both, 'primary')).toBeUndefined();
    expect(paneWith('a', pane([note], 'note-n'), undefined, 'secondary')).toBeUndefined();
  });
});
