import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_PALETTE } from '@/constants/highlight';
import { colorLabel, defaultHighlightColor, highlightColors, setHighlightColors, shownColors, watchHighlightColors } from './highlightColors';

const KEY = 'neutrino.highlightColors';
const stored = new Map<string, string>();
const all = HIGHLIGHT_PALETTE.map((c) => c.value);

beforeEach(() => {
  stored.clear();
  const target = new EventTarget();
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('highlight colors', () => {
  it('starts with every color on the bar and yellow first', () => {
    expect(shownColors(highlightColors()).map((c) => c.value)).toEqual(all);
    expect(defaultHighlightColor()).toBe(DEFAULT_HIGHLIGHT_COLOR);
  });

  it('keeps the same object until something changes', () => {
    const before = highlightColors();
    expect(highlightColors()).toBe(before);
    setHighlightColors({ last: all[2] });
    expect(highlightColors()).not.toBe(before);
  });

  it('tells its watchers', () => {
    const onChange = vi.fn();
    const stop = watchHighlightColors(onChange);
    setHighlightColors({ picker: 'last' });
    stop();
    setHighlightColors({ picker: 'all' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('marks with the last color only when asked to', () => {
    setHighlightColors({ last: all[2] });
    expect(defaultHighlightColor()).toBe(all[0]);
    setHighlightColors({ picker: 'last' });
    expect(defaultHighlightColor()).toBe(all[2]);
  });

  it('never marks with a color taken off the bar', () => {
    setHighlightColors({ picker: 'last', last: all[2], hidden: [all[0], all[2]] });
    expect(defaultHighlightColor()).toBe(all[1]);
  });

  it('keeps one color when all are taken off', () => {
    setHighlightColors({ hidden: all });
    expect(shownColors(highlightColors()).map((c) => c.value)).toEqual([all[0]]);
  });

  it('names a color after its label, or after the color itself', () => {
    setHighlightColors({ labels: { [all[0]]: '  Main idea ', [all[1]]: '  ' } });
    expect(colorLabel(highlightColors(), all[0])).toBe('Main idea');
    expect(colorLabel(highlightColors(), all[1])).toBe('Blue');
    expect(colorLabel(highlightColors(), all[0].toUpperCase())).toBe('Main idea');
  });

  it.each(['not json', 'null', '[]', '{"picker":"x","hidden":"y","labels":[1],"last":5}', '{"hidden":[1],"labels":{"#ffff00":3}}'])(
    'ignores broken storage: %s',
    (raw) => {
      stored.set(KEY, raw);
      expect(highlightColors()).toEqual({ picker: 'all', hidden: [], labels: {}, last: DEFAULT_HIGHLIGHT_COLOR });
    }
  );
});
