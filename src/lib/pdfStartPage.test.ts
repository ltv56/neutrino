import { describe, it, expect } from 'vitest';
import { chooseStartPage } from './pdfStartPage';

describe('chooseStartPage', () => {
  it('opens at the requested page only once, then where reading stopped', () => {
    const openAt = { page: 3 };
    expect(chooseStartPage({ openAt, readingProgress: 7, numPages: 10 })).toBe(3);
    expect(chooseStartPage({ openAt, readingProgress: 7, numPages: 10 })).toBe(7);
  });

  it('honours a new request for the same page', () => {
    expect(chooseStartPage({ openAt: { page: 3 }, readingProgress: 7, numPages: 10 })).toBe(3);
    expect(chooseStartPage({ openAt: { page: 3 }, readingProgress: 7, numPages: 10 })).toBe(3);
  });

  it('ignores a requested page outside the document', () => {
    expect(chooseStartPage({ openAt: { page: 11 }, readingProgress: 0, numPages: 10 })).toBe(1);
    expect(chooseStartPage({ openAt: { page: 0 }, readingProgress: 4, numPages: 10 })).toBe(4);
    expect(chooseStartPage({ openAt: { page: -2 }, readingProgress: 0, numPages: 10 })).toBe(1);
  });

  it('ignores progress past the end or not started', () => {
    expect(chooseStartPage({ readingProgress: 12, numPages: 10 })).toBe(1);
    expect(chooseStartPage({ readingProgress: 0, numPages: 10 })).toBe(1);
  });
});
