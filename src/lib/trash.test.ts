import { describe, expect, it } from 'vitest';
import { daysLeft, deletedLabel, expiredCount } from './trash';

const now = new Date(2026, 11, 22, 9, 0);
const at = (day: number, hour = 9): string => new Date(2026, 11, day, hour).toISOString();

describe('trash', () => {
  it('labels the delete date by calendar day', () => {
    expect(deletedLabel(at(22, 0), now)).toBe('today');
    expect(deletedLabel(at(21, 23), now)).toBe('yesterday');
    expect(deletedLabel(at(1), now)).toBe('21 days ago');
  });

  it('counts the days left, never below zero', () => {
    expect(daysLeft(at(22), 30, now)).toBe(30);
    expect(daysLeft(at(1), 30, now)).toBe(9);
    expect(daysLeft(at(1), 7, now)).toBe(0);
  });

  it('counts what a shorter limit would remove', () => {
    const items = [{ deleted_at: at(22) }, { deleted_at: at(15) }, { deleted_at: at(1) }];
    expect(expiredCount(items, 7, now)).toBe(2);
    expect(expiredCount(items, 30, now)).toBe(0);
    expect(expiredCount(items, null, now)).toBe(0);
  });
});
