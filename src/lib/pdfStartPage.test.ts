import { describe, it, expect } from 'vitest';
import { chooseStartPage } from './pdfStartPage';

describe('chooseStartPage', () => {
  it('prefers an explicit initial page and marks it used', () => {
    expect(chooseStartPage({ initialPage: 3, initialConsumed: false, readingProgress: 7, numPages: 10 })).toEqual({ page: 3, usedInitial: true });
  });

  it('falls back to reading progress once the initial page was consumed', () => {
    expect(chooseStartPage({ initialPage: 3, initialConsumed: true, readingProgress: 7, numPages: 10 })).toEqual({ page: 7, usedInitial: false });
  });

  it('ignores an initial page past the end', () => {
    expect(chooseStartPage({ initialPage: 11, initialConsumed: false, readingProgress: 0, numPages: 10 })).toEqual({ page: 1, usedInitial: false });
  });

  it('ignores progress past the end or not started', () => {
    expect(chooseStartPage({ initialConsumed: false, readingProgress: 12, numPages: 10 }).page).toBe(1);
    expect(chooseStartPage({ initialConsumed: false, readingProgress: 0, numPages: 10 }).page).toBe(1);
  });

  it('rejects page 0 and negative initial pages', () => {
    expect(chooseStartPage({ initialPage: 0, initialConsumed: false, readingProgress: 4, numPages: 10 }).page).toBe(4);
    expect(chooseStartPage({ initialPage: -2, initialConsumed: false, readingProgress: 0, numPages: 10 }).page).toBe(1);
  });
});
