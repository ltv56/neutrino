import { describe, expect, it } from 'vitest';
import { peekKey, peekPage, peekSize, placeAtLink, placeBesidePanel, placePeek } from './peek';

const key = (k: string, more = {}) => ({
  key: k,
  repeat: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...more,
});

describe('peekKey', () => {
  it('opens and closes with Space', () => {
    expect(peekKey(key(' '), false)).toBe('open');
    expect(peekKey(key(' '), true)).toBe('close');
  });

  it('does not flicker while Space is held', () => {
    expect(peekKey(key(' ', { repeat: true }), false)).toBe('ignore');
    expect(peekKey(key(' ', { repeat: true }), true)).toBe('ignore');
  });

  it('closes with Esc only when open', () => {
    expect(peekKey(key('Escape'), true)).toBe('close');
    expect(peekKey(key('Escape'), false)).toBeNull();
  });

  it('leaves Space with a modifier and other keys alone', () => {
    expect(peekKey(key(' ', { ctrlKey: true }), false)).toBeNull();
    expect(peekKey(key(' ', { shiftKey: true }), true)).toBeNull();
    expect(peekKey(key('ArrowDown'), true)).toBeNull();
    expect(peekKey(key('a'), false)).toBeNull();
  });
});

describe('peekKey in a text field', () => {
  it('leaves Space to the text and takes Ctrl+Space', () => {
    expect(peekKey(key(' '), false, true)).toBeNull();
    expect(peekKey(key(' '), true, true)).toBeNull();
    expect(peekKey(key(' ', { ctrlKey: true }), false, true)).toBe('open');
    expect(peekKey(key(' ', { ctrlKey: true }), true, true)).toBe('close');
    expect(peekKey(key(' ', { ctrlKey: true, repeat: true }), true, true)).toBe('ignore');
  });

  it('closes with Esc, and leaves Ctrl+Shift+Space and AltGr alone', () => {
    expect(peekKey(key('Escape'), true, true)).toBe('close');
    expect(peekKey(key(' ', { ctrlKey: true, shiftKey: true }), false, true)).toBeNull();
    expect(peekKey(key(' ', { ctrlKey: true, altKey: true }), false, true)).toBeNull();
  });
});

describe('peekPage', () => {
  it('shows the page being read, or the first one', () => {
    expect(peekPage(12, 30)).toBe(12);
    expect(peekPage(0, 30)).toBe(1);
  });

  it('falls back to the first page when the file has fewer pages now', () => {
    expect(peekPage(31, 30)).toBe(1);
    expect(peekPage(-2, 30)).toBe(1);
    expect(peekPage(Number.NaN, 30)).toBe(1);
  });
});

describe('peekSize', () => {
  it('uses the chosen size in a normal window', () => {
    expect(peekSize('medium', 720)).toEqual({ width: 430, height: 430 });
    expect(peekSize('small', 1000)).toEqual({ width: 340, height: 280 });
    expect(peekSize('large', 1000)).toEqual({ width: 540, height: 560 });
  });

  it('is smaller in a small window', () => {
    expect(peekSize('medium', 600)).toEqual({ width: 353, height: 318 });
    expect(peekSize('medium', 400)).toEqual({ width: 353, height: 318 });
  });
});

describe('placeBesidePanel', () => {
  const panel = { width: 672, top: 96 };

  it('centers the panel and the card together', () => {
    expect(placeBesidePanel(panel, { width: 430, height: 430 }, { width: 1200, height: 800 })).toEqual({
      panel: { left: 44, width: 672 },
      card: { left: 726, top: 96, width: 430, height: 430 },
    });
  });

  it('narrows the panel when both do not fit', () => {
    expect(placeBesidePanel(panel, { width: 353, height: 318 }, { width: 860, height: 600 })).toEqual({
      panel: { left: 8, width: 481 },
      card: { left: 499, top: 96, width: 353, height: 318 },
    });
  });

  it('keeps the panel usable next to a large card in the smallest window', () => {
    const { panel: narrow, card } = placeBesidePanel(panel, { width: 540, height: 560 }, { width: 800, height: 600 });
    expect(narrow.width).toBe(360);
    expect(card).toEqual({ left: 378, top: 96, width: 414, height: 496 });
  });
});

describe('placeAtLink', () => {
  const view = { width: 1180, height: 720, top: 36 };
  const size = { width: 430, height: 430 };
  const link = { left: 400, top: 120, right: 480, bottom: 140 };

  it('opens under the link', () => {
    expect(placeAtLink(link, size, view)).toEqual({ left: 400, top: 146, width: 430, height: 430 });
  });

  it('opens above when there is more room there', () => {
    expect(placeAtLink({ ...link, top: 600, bottom: 620 }, size, view)).toMatchObject({ top: 164, height: 430 });
  });

  it('gets shorter rather than cover the link', () => {
    expect(placeAtLink({ ...link, top: 360, bottom: 380 }, size, view)).toMatchObject({ top: 386, height: 326 });
  });

  it('stays inside the window for a link at the right edge', () => {
    expect(placeAtLink({ ...link, left: 1100, right: 1170 }, size, view).left).toBe(1180 - 430 - 8);
  });
});

describe('placePeek', () => {
  const view = { width: 1180, height: 720, top: 36 };
  const row = { left: 14, top: 200, right: 280, bottom: 228 };
  const size = { width: 430, height: 430 };

  it('sits beside the row, its header level with it', () => {
    expect(placePeek(row, size, view)).toEqual({ left: 290, top: 194, width: 430, height: 430 });
  });

  it('stays inside the window for the last and the first rows', () => {
    expect(placePeek({ ...row, top: 680, bottom: 708 }, size, view).top).toBe(720 - 430 - 8);
    expect(placePeek({ ...row, top: 20, bottom: 48 }, size, view).top).toBe(44);
  });

  it('gets narrower rather than cover the row', () => {
    expect(placePeek(row, size, { ...view, width: 640 })).toMatchObject({ left: 290, width: 342 });
  });

  it('is never too narrow to read, even if it covers the row then', () => {
    expect(placePeek(row, size, { ...view, width: 480 })).toMatchObject({ left: 212, width: 260 });
  });

  it('covers the end of a row that is as wide as the window, never its start', () => {
    const wide = { left: 320, top: 200, right: 1160, bottom: 236 };
    expect(placePeek(wide, size, view)).toMatchObject({ left: 742, top: 194, width: 430 });
    expect(placePeek({ ...wide, left: 640 }, size, view)).toMatchObject({ left: 840, width: 332 });
  });

  it('is never taller than the window', () => {
    expect(placePeek(row, size, { ...view, height: 300 })).toMatchObject({ top: 44, height: 248 });
  });
});
