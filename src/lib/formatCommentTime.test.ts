import { describe, expect, it } from 'vitest';
import { formatCommentTime } from './formatCommentTime';

const now = new Date(2026, 10, 11, 18, 0); // local 11 Nov 2026 18:00

describe('formatCommentTime', () => {
  it('shows time and Today for the same day', () => {
    expect(formatCommentTime(new Date(2026, 10, 11, 15, 19).toISOString(), now)).toBe('15:19 Today');
  });

  it('shows Yesterday for the previous day', () => {
    expect(formatCommentTime(new Date(2026, 10, 10, 9, 5).toISOString(), now)).toBe('09:05 Yesterday');
  });

  it('shows day and month within the same year', () => {
    expect(formatCommentTime(new Date(2026, 8, 3, 7, 30).toISOString(), now)).toBe('3 Sep, 07:30');
  });

  it('adds the year for older dates', () => {
    expect(formatCommentTime(new Date(2025, 0, 20, 21, 0).toISOString(), now)).toBe('20 Jan 2025, 21:00');
  });

  it('reads SQLite timestamps without a zone as UTC', () => {
    const utc = new Date(Date.UTC(2026, 10, 11, 6, 0));
    const sqlite = utc.toISOString().slice(0, 19).replace('T', ' ');
    expect(formatCommentTime(sqlite, now)).toBe(formatCommentTime(utc.toISOString(), now));
  });

  it('returns an empty string for garbage', () => {
    expect(formatCommentTime('nope', now)).toBe('');
  });
});
