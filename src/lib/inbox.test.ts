import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@/services/inbox';
import { inboxKey, inboxRows, selectedIndex, shownLines, sortAll, upNext, withCopies, type InboxView } from './inbox';

const press = (key: string, code: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key, code, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false, ...extra }) as KeyboardEvent;

describe('inboxKey', () => {
  it('knows the keys, also with Caps Lock on', () => {
    expect(inboxKey(press('ArrowDown', 'ArrowDown'))).toBe('next');
    expect(inboxKey(press('j', 'KeyJ'))).toBe('next');
    expect(inboxKey(press('k', 'KeyK'))).toBe('previous');
    expect(inboxKey(press('Enter', 'Enter'))).toBe('open');
    expect(inboxKey(press('E', 'KeyE'))).toBe('keep');
    expect(inboxKey(press('m', 'KeyM'))).toBe('move');
    expect(inboxKey(press('Delete', 'Delete'))).toBe('delete');
    expect(inboxKey(press('z', 'KeyZ'))).toBe('undo');
    expect(inboxKey(press('z', 'KeyZ', { ctrlKey: true }))).toBe('undo');
    expect(inboxKey(press('x', 'KeyX'))).toBeNull();
  });

  it('leaves the shortcuts of the app alone', () => {
    expect(inboxKey(press('e', 'KeyE', { ctrlKey: true }))).toBeNull();
    expect(inboxKey(press('k', 'KeyK', { ctrlKey: true }))).toBeNull();
    expect(inboxKey(press('ArrowLeft', 'ArrowLeft', { altKey: true }))).toBeNull();
    expect(inboxKey(press('z', 'KeyZ', { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it('a held key moves on but sorts only one note', () => {
    expect(inboxKey(press('ArrowDown', 'ArrowDown', { repeat: true }))).toBe('next');
    for (const [key, code] of [['e', 'KeyE'], ['Delete', 'Delete'], ['m', 'KeyM'], ['z', 'KeyZ'], ['Enter', 'Enter']]) {
      expect(inboxKey(press(key, code, { repeat: true }))).toBeNull();
    }
  });

  it('reads what a Vietnamese keyboard makes of two letters', () => {
    // UniKey turns the second E of "ee" into Backspace and a typed "ê", which has no key code
    expect(inboxKey(press('Backspace', 'Backspace'))).toBeNull();
    expect(inboxKey(press('ê', ''))).toBe('keep');
    // "ej"
    expect(inboxKey(press('ẹ', ''))).toBe('next');
    // "eme" comes back as "êm": only the E was pressed
    expect(inboxKey(press('m', ''))).toBeNull();
  });
});

describe('selectedIndex', () => {
  const ids = ['a', 'b', 'c'];

  it('follows the note when others come or go', () => {
    expect(selectedIndex(ids, { id: 'b', index: 0 })).toBe(1);
  });

  it('takes the next note when the selected one is sorted', () => {
    expect(selectedIndex(['a', 'c'], { id: 'b', index: 1 })).toBe(1);
    expect(selectedIndex(['b', 'c'], { id: 'a', index: 0 })).toBe(0);
  });

  it('takes the one before when it was the last', () => {
    expect(selectedIndex(['a', 'b'], { id: 'c', index: 2 })).toBe(1);
  });

  it('has nothing to select in an empty list', () => {
    expect(selectedIndex([], { id: 'a', index: 0 })).toBe(-1);
  });
});

const item = (id: string, source: string | null, extra: Partial<InboxItem> = {}): InboxItem => ({
  id, source, title: id, note_type: 'capture', text: id, session_id: null, session_title: null, saved_at: '', copies: [], ...extra,
});

const shape = (items: InboxItem[], shown: [string, number][] = []): string[] =>
  inboxRows(items, new Map(shown.map(([source, count]) => [`stack:${source}`, count]))).map((row) => {
    if (row.kind === 'stack') return `${row.source} (${row.items.length})${row.isOpen ? ' open' : ''}`;
    if (row.kind === 'more') return `${row.left} more`;
    return row.isInStack ? `- ${row.item.id}` : row.item.id;
  });

describe('inboxRows', () => {
  const page = ['a', 'b', 'c', 'd'].map((id) => item(id, 'Page'));

  it('puts the notes of one source in one row, where its newest note is', () => {
    expect(shape([page[0], item('x', 'Other'), page[1], item('y', 'Third'), page[2]])).toEqual(['Page (3)', 'x', 'y']);
    expect(shape([])).toEqual([]);
  });

  it('an open stack shows its first notes and how many are left', () => {
    expect(shape(page, [['Page', 2]])).toEqual(['Page (4) open', '- a', '- b', '2 more']);
    expect(shape(page, [['Page', 4]])).toEqual(['Page (4) open', '- a', '- b', '- c', '- d']);
    // the last one stands alone again
    expect(shape(page.slice(3), [['Page', 4]])).toEqual(['d']);
  });

  it('keeps quick notes and notes without a source apart', () => {
    const quick = ['q', 'r'].map((id) => item(id, null, { note_type: 'quick-capture' }));
    expect(shape([...quick, item('m', null), item('n', null)])).toEqual(['Quick notes (2)', 'No source (2)']);
    // a page can be called that
    expect(shape([quick[0], item('p', 'Quick notes'), quick[1]])).toEqual(['Quick notes (2)', 'p']);
  });

  it('the list shows every note, with the source over the first one', () => {
    const rows = inboxRows([page[0], item('x', 'Other'), page[1]], new Map([['stack:Page', 1]]), 'list');
    expect(rows.map((row) => row.kind === 'note' && [row.item.id, row.heading?.source, row.heading?.items.length])).toEqual([
      ['a', 'Page', 2],
      ['b', undefined, undefined],
      ['x', 'Other', 1],
    ]);
  });

  it('names the source on a note only when nothing above it does', () => {
    const named = (view: InboxView): string[] =>
      inboxRows([...page, item('x', 'Other')], new Map([['stack:Page', 2]]), view).flatMap((row) =>
        row.kind === 'note' && row.isAlone ? [row.id] : []
      );
    expect(named('stacks')).toEqual(['x']);
    expect(named('list')).toEqual([]);
  });

  it('gives every row its own id', () => {
    const ids = inboxRows([...page, item('Page', null)], new Map([['stack:Page', 1]])).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('shownLines', () => {
  it('shows a passage as it is and a quick note without its Markdown', () => {
    expect(shownLines(item('a', 'Page', { text: '# 1\n2 * 3 * 4' }))).toEqual(['# 1', '2 * 3 * 4']);
    expect(shownLines(item('a', null, { note_type: 'quick-capture', text: '# Call\n\n- **Ann**' }))).toEqual(['Call', 'Ann']);
    expect(shownLines(item('a', null, { note_type: 'quick-capture', text: 'So\n$$\na * b\n* c\n$$\nend' }))).toEqual(['So', 'a * b * c', 'end']);
    expect(shownLines(item('Untitled', null, { text: ' ' }))).toEqual(['Untitled']);
  });
});

describe('sortAll', () => {
  const log: string[] = [];
  const sort = (failing: string[], failingUndo: string[] = []) => async (id: string): Promise<() => Promise<void>> => {
    if (failing.includes(id)) throw new Error(id);
    log.push(id);
    return async () => {
      if (failingUndo.includes(id)) throw new Error(`undo ${id}`);
      log.push(`undo ${id}`);
    };
  };

  it('one note that fails does not stop the others', async () => {
    log.length = 0;
    const { count, undo } = await sortAll(['a', 'b', 'c'], sort(['b']));
    expect(count).toBe(2);
    await undo();
    expect(log).toEqual(['a', 'c', 'undo c', 'undo a']);
  });

  it('says so when none could be sorted', async () => {
    await expect(sortAll(['a', 'b'], sort(['a', 'b']))).rejects.toThrow('a');
  });

  it('brings back the rest when one cannot be undone', async () => {
    log.length = 0;
    const { undo } = await sortAll(['a', 'b', 'c'], sort([], ['b']));
    await expect(undo()).rejects.toThrow('undo b');
    expect(log).toEqual(['a', 'b', 'c', 'undo c', 'undo a']);
  });
});

describe('withCopies', () => {
  const log: string[] = [];
  const step = (name: string, failing: string[] = []) => async (): Promise<() => Promise<void>> => {
    if (failing.includes(name)) throw new Error(name);
    log.push(name);
    return async () => void log.push(`undo ${name}`);
  };
  const run = (failing: string[]): Promise<() => Promise<void>> => {
    log.length = 0;
    return withCopies(step('sort', failing), (id) => step(id, failing)())(item('new', 'Page', { copies: ['b', 'a'] }));
  };

  it('puts the copies away before the note, so that they do not come up in its place', async () => {
    const undo = await run([]);
    expect(log).toEqual(['b', 'a', 'sort']);
    await undo();
    expect(log.slice(3)).toEqual(['undo sort', 'undo a', 'undo b']);
  });

  it('brings the copies back when the note itself could not be sorted', async () => {
    await expect(run(['sort'])).rejects.toThrow('sort');
    expect(log).toEqual(['b', 'a', 'undo a', 'undo b']);
  });

  it('a copy that stays is no reason to leave the note', async () => {
    await run(['b', 'a']);
    expect(log).toEqual(['sort']);
  });
});

describe('upNext', () => {
  const notes = ['a', 'b', 'c'].map((id) => item(id, null));

  it('is the newest note that was not skipped', () => {
    expect(upNext(notes, [])?.id).toBe('a');
    expect(upNext(notes, ['a'])?.id).toBe('b');
    // an undone note comes back in front
    expect(upNext(notes.slice(1), ['c'])?.id).toBe('b');
    expect(upNext([], ['a'])).toBeUndefined();
  });

  it('starts over with the one skipped first, leaving out those sorted since', () => {
    expect(upNext(notes, ['b', 'a', 'c'])?.id).toBe('b');
    expect(upNext(notes, ['gone', 'c', 'a', 'b'])?.id).toBe('c');
  });
});
