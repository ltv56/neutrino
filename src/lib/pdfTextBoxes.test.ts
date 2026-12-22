import { describe, expect, it } from 'vitest';
import { textBox, type PlacedText } from './pdfTextBoxes';

// 0.5em a letter, 0.25em a space
const measure = (text: string): number => [...text].reduce((sum, ch) => sum + (ch === ' ' ? 0.25 : 0.5), 0);

// 10px text with its baseline at (100, 200) on a page drawn 1000 x 500
const placed = (str: string, width: number, extra: Partial<PlacedText> = {}): PlacedText => ({
  str,
  width,
  matrix: [10, 0, 0, -10, 100, 200],
  ...extra,
});
const page = { width: 1000, height: 500 };
const px = (item: PlacedText, from: number, to: number, exact = true) => {
  const box = textBox(item, from, to, page, measure, exact);
  return {
    left: box.left * 1000,
    right: (box.left + box.width) * 1000,
    top: box.top * 500,
    bottom: (box.top + box.height) * 500,
  };
};
const PAD = 0.5;

describe('textBox', () => {
  it('covers the letters asked for, with a little room on both sides', () => {
    const box = px(placed('abcd', 20), 1, 3);
    expect(box.left).toBeCloseTo(105 - PAD);
    expect(box.right).toBeCloseTo(115 + PAD);
  });

  it('sits around the baseline', () => {
    const box = px(placed('abcd', 20), 0, 4);
    expect(box.top).toBeLessThan(193);
    expect(box.top).toBeGreaterThan(190);
    expect(box.bottom).toBeGreaterThan(202);
    expect(box.bottom).toBeLessThan(204);
  });

  it('gives the slack of a justified line to its spaces, not to its letters', () => {
    // natural width 35: 6 letters and 2 spaces; the line is 6 wider, so 3 more a space
    const box = px(placed('ab cd ef', 41), 3, 5);
    expect(box.left).toBeCloseTo(100 + 10 + 2.5 + 3 - PAD);
    expect(box.right).toBeCloseTo(100 + 10 + 2.5 + 3 + 10 + PAD);
  });

  it('stretches the letters when there is no space to take the slack', () => {
    const box = px(placed('abcd', 40), 2, 4);
    expect(box.left).toBeCloseTo(120 - PAD);
    expect(box.right).toBeCloseTo(140 + PAD);
  });

  it('stretches everything when the font is only a stand-in, or the slack is too much for spaces', () => {
    // natural width 22.5
    expect(px(placed('ab cd', 45), 3, 5, false).left).toBeCloseTo(100 + 25 - PAD);
    expect(px(placed('ab cd', 45), 3, 5).left).toBeCloseTo(100 + 25 - PAD);
  });

  it('follows text turned upwards', () => {
    // reads bottom to top: x runs up the page, the letters' top points left
    const box = px(placed('abcd', 20, { matrix: [0, -10, -10, 0, 100, 200] }), 0, 2);
    expect(box.bottom).toBeCloseTo(200 + PAD);
    expect(box.top).toBeCloseTo(190 - PAD);
    expect(box.left).toBeLessThan(93);
    expect(box.right).toBeGreaterThan(102);
  });

  it('counts from the right for right-to-left text', () => {
    const box = px(placed('abcd', 20, { rtl: true }), 0, 1);
    expect(box.left).toBeCloseTo(115 - PAD);
    expect(box.right).toBeCloseTo(120 + PAD);
  });

  it('gives a finite box for text without width', () => {
    const box = textBox(placed('', 0), 0, 0, page, measure, true);
    expect(Object.values(box).every(Number.isFinite)).toBe(true);
  });
});
