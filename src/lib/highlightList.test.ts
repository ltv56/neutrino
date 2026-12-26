import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/types';
import { ALL_SHOWN, type HighlightFilter } from './highlightFilter';
import { groupByPage, listNotice, nearestGroup, quoteOf } from './highlightList';

const make = (id: string, over: Partial<Highlight> = {}): Highlight =>
  ({ id, page_number: 1, session_id: null, metadata: { color: '#ffff00' }, position_data: { rects: [] }, ...over }) as Highlight;

describe('groupByPage', () => {
  it('keeps the order within a page and sorts the pages', () => {
    const groups = groupByPage([make('c', { page_number: 4 }), make('a'), make('b'), make('d', { page_number: 4 })]);
    expect(groups.map(({ page, highlights }) => [page, highlights.map((h) => h.id)])).toEqual([
      [1, ['a', 'b']],
      [4, ['c', 'd']],
    ]);
  });

  it('is empty without highlights', () => {
    expect(groupByPage([])).toEqual([]);
  });
});

describe('nearestGroup', () => {
  const groups = groupByPage([make('a', { page_number: 3 }), make('b', { page_number: 7 })]);

  it('is the page on screen, or the last one before it', () => {
    expect(nearestGroup(groups, 7)?.page).toBe(7);
    expect(nearestGroup(groups, 6)?.page).toBe(3);
    expect(nearestGroup(groups, 90)?.page).toBe(7);
  });

  it('is the first one when all come later', () => {
    expect(nearestGroup(groups, 1)?.page).toBe(3);
    expect(nearestGroup([], 1)).toBeUndefined();
  });
});

describe('quoteOf', () => {
  it('joins the lines of the PDF', () => {
    expect(quoteOf(make('a', { content: ' a unidirec-\ntional  model\n' }))).toBe('a unidirectional model');
  });

  it('names a figure, and a highlight without text', () => {
    expect(quoteOf(make('a', { position_data: { area: { x: 0, y: 0, width: 1, height: 1 } } }))).toBe('Figure');
    expect(quoteOf(make('a', { content: '  ' }))).toBe('No text');
  });
});

describe('listNotice', () => {
  const mine = make('mine', { session_id: 'here' });
  const blue = make('blue', { session_id: 'here', metadata: { color: '#00bfff' } });
  const other = make('other', { session_id: 'there' });
  const all = [mine, blue, other];
  const notice = (filter: Partial<HighlightFilter>, highlights = all) => listNotice(highlights, { ...ALL_SHOWN, ...filter }, 'here');
  const noBlue = new Set(['#00bfff']);

  it('says why some are missing', () => {
    expect(notice({ others: 'hide' })).toEqual({ text: '1 from another session hidden', action: 'show' });
    expect(notice({ hiddenColors: noBlue })).toEqual({ text: '1 hidden by color', action: 'show' });
    expect(notice({ others: 'hide', hiddenColors: noBlue })).toEqual({ text: 'Hidden: 1 from another session, 1 by color', action: 'show' });
  });

  it('speaks of several', () => {
    expect(notice({ others: 'hide' }, [mine, other, make('o2', { session_id: 'there' })])?.text).toBe('2 from other sessions hidden');
  });

  it('counts one that both would hide once, with its session', () => {
    const otherBlue = make('x', { session_id: 'there', metadata: { color: '#00bfff' } });
    expect(notice({ others: 'hide', hiddenColors: noBlue }, [mine, otherBlue])).toEqual({ text: '1 from another session hidden', action: 'show' });
  });

  it('offers to hide what other sessions made', () => {
    expect(notice({})).toEqual({ text: 'Showing 1 from another session', action: 'hide' });
    expect(notice({ others: 'faded' })).toEqual({ text: 'Showing 1 from another session', action: 'hide' });
  });

  it('is quiet when there is nothing to say', () => {
    expect(notice({}, [mine, blue])).toBeNull();
    expect(notice({ others: 'hide' }, [])).toBeNull();
  });
});
