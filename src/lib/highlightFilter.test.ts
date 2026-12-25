import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/types';
import { ALL_SHOWN, filterHighlights, onlyColor, toggleSession, type HighlightFilter } from './highlightFilter';

const YELLOW = '#ffff00';
const BLUE = '#00bfff';
const make = (id: string, over: Partial<Highlight> = {}): Highlight =>
  ({ id, session_id: null, metadata: { color: YELLOW }, position_data: { rects: [] }, ...over }) as Highlight;

const mine = make('mine', { session_id: 'here' });
const shared = make('shared');
const other = make('other', { session_id: 'there', metadata: { color: BLUE } });
const all = [mine, shared, other];
const run = (filter: Partial<HighlightFilter>, highlights = all, sessionId: string | undefined = 'here') => {
  const result = filterHighlights(highlights, { ...ALL_SHOWN, ...filter }, sessionId);
  return { shown: result.shown.map((h) => h.id), faded: [...result.fadedIds], hidden: result.hiddenCount };
};

describe('filterHighlights', () => {
  it('shows everything until told otherwise', () => {
    expect(run({})).toEqual({ shown: ['mine', 'shared', 'other'], faded: [], hidden: 0 });
  });

  it('hides, fades or shows what other sessions made, never the shared ones', () => {
    expect(run({ others: 'hide' })).toEqual({ shown: ['mine', 'shared'], faded: [], hidden: 1 });
    expect(run({ others: 'faded' })).toEqual({ shown: ['mine', 'shared', 'other'], faded: ['other'], hidden: 0 });
  });

  it('hides one session of several', () => {
    const third = make('third', { session_id: 'elsewhere' });
    expect(run({ hiddenSessions: new Set(['there']) }, [...all, third])).toEqual({ shown: ['mine', 'shared', 'third'], faded: [], hidden: 1 });
  });

  it('ignores a tick on the session that is open now', () => {
    expect(run({ hiddenSessions: new Set(['here']) }).shown).toEqual(['mine', 'shared', 'other']);
  });

  it('has no other sessions while none is open', () => {
    const result = filterHighlights(all, { ...ALL_SHOWN, others: 'hide' }, undefined);
    expect(result.shown).toHaveLength(3);
    expect(result.sessions.size).toBe(0);
  });

  it('hides a color, and counts a highlight without one as yellow', () => {
    const old = make('old', { metadata: undefined });
    expect(run({ hiddenColors: new Set([YELLOW]) }, [...all, old])).toEqual({ shown: ['other'], faded: [], hidden: 3 });
  });

  it('keeps comments and figures, which have no color', () => {
    const comment = make('comment', { metadata: { kind: 'comment' } });
    const figure = make('figure', { position_data: { area: { x: 0, y: 0, width: 1, height: 1 } } });
    expect(run({ hiddenColors: new Set([YELLOW]) }, [comment, figure]).shown).toEqual(['comment', 'figure']);
  });

  it('keeps what a link or the reader just asked for', () => {
    const filter = { others: 'hide' as const, hiddenColors: new Set([BLUE, YELLOW]), keep: new Set(['other']) };
    expect(run(filter)).toEqual({ shown: ['other'], faded: [], hidden: 2 });
  });

  it('counts colors of what the sessions let through, and sessions whatever is hidden', () => {
    const result = filterHighlights(all, { ...ALL_SHOWN, others: 'hide', hiddenColors: new Set([YELLOW]) }, 'here');
    expect([...result.colors]).toEqual([[YELLOW, 2]]);
    expect([...result.sessions]).toEqual([['there', 1]]);
  });
});

describe('onlyColor', () => {
  it('hides the other colors, and brings them back the second time', () => {
    const next = onlyColor(ALL_SHOWN, BLUE, [YELLOW, BLUE, '#a855f7']);
    expect(next.hiddenColors).toEqual(new Set([YELLOW, '#a855f7']));
    expect(onlyColor({ ...ALL_SHOWN, ...next }, BLUE, [YELLOW, BLUE, '#a855f7']).hiddenColors.size).toBe(0);
  });

  it('shows a hidden color', () => {
    expect(onlyColor({ ...ALL_SHOWN, hiddenColors: new Set([BLUE]) }, BLUE, [YELLOW, BLUE]).hiddenColors).toEqual(new Set([YELLOW]));
  });
});

describe('toggleSession', () => {
  it('shows only the picked one while all are hidden', () => {
    const next = toggleSession({ ...ALL_SHOWN, others: 'hide' }, 'a', ['a', 'b', 'c']);
    expect(next).toEqual({ others: 'show', hiddenSessions: new Set(['b', 'c']) });
  });

  it('takes one away and puts it back otherwise', () => {
    const off = toggleSession({ ...ALL_SHOWN, others: 'faded' }, 'a', ['a', 'b']);
    expect(off).toEqual({ others: 'faded', hiddenSessions: new Set(['a']) });
    expect(toggleSession({ ...ALL_SHOWN, ...off }, 'a', ['a', 'b']).hiddenSessions.size).toBe(0);
  });
});
