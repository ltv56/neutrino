import { describe, expect, it } from 'vitest';
import type { Tab } from '@/components/layout/TabBar';
import { paneShowing } from './shownPane';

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
