import { describe, expect, it } from 'vitest';
import { headingAbove } from './headingAbove';

describe('headingAbove', () => {
  const text = '# One\n\nText\n## Two **bold** ##\n\nhere\n# Three';

  it('gives the nearest heading before a place, as plain text', () => {
    expect(headingAbove(text, text.indexOf('here'))).toBe('Two bold');
    expect(headingAbove(text, text.indexOf('Text'))).toBe('One');
  });

  it('skips comments in code, and answers without a heading', () => {
    expect(headingAbove('# One\n```sh\n# not a heading\n```\nhere', 32)).toBe('One');
    expect(headingAbove('Text\nhere', 5)).toBeNull();
  });
});
