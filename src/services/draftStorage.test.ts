import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftStorage } from './draftStorage';

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
  vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00') });
});

describe('draftStorage.keep', () => {
  it('stores a new note as the draft in progress', () => {
    draftStorage.keep('hello', null, 'hello');
    expect(draftStorage.getDraft()?.content).toBe('hello');
    expect(draftStorage.getDrafts()).toEqual([]);
  });

  it('forgets the draft in progress once it is emptied', () => {
    draftStorage.keep('hello', null, 'hello');
    draftStorage.keep('  ', null, '');
    expect(draftStorage.getDraft()).toBeNull();
  });

  it('writes edits of a saved draft under the same id, on top of the list', () => {
    draftStorage.addDraft('one', 'one');
    const { id } = draftStorage.getDrafts()[0];
    vi.advanceTimersByTime(5);
    draftStorage.addDraft('two', 'two');
    vi.advanceTimersByTime(5);
    draftStorage.keep('one edited', id, 'one edited');
    expect(draftStorage.getDrafts()).toMatchObject([{ id, content: 'one edited', title: 'one edited', timestamp: Date.now() }, { content: 'two' }]);
    expect(draftStorage.getDraft()).toBeNull();
  });

  it('leaves a saved draft alone when it was only opened', () => {
    draftStorage.addDraft('one', 'one');
    vi.advanceTimersByTime(5);
    draftStorage.addDraft('two', 'two');
    const before = draftStorage.getDrafts();
    vi.advanceTimersByTime(5);
    draftStorage.keep('one', before[1].id, 'one');
    expect(draftStorage.getDrafts()).toEqual(before);
  });

  it('keeps the last text of a saved draft that is emptied', () => {
    draftStorage.addDraft('one', 'one');
    draftStorage.keep('', draftStorage.getDrafts()[0].id, '');
    expect(draftStorage.getDrafts()).toMatchObject([{ content: 'one' }]);
  });

  it('puts back a draft that was removed from the list while being edited', () => {
    draftStorage.keep('still here', 'draft-1', 'still here');
    expect(draftStorage.getDrafts()).toMatchObject([{ id: 'draft-1', content: 'still here' }]);
  });
});
