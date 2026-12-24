import { describe, expect, it } from 'vitest';
import { inboxKey, selectedIndex } from './inbox';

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
