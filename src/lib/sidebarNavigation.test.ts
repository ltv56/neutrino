import { describe, expect, it } from 'vitest';
import { nextSidebarIndex } from './sidebarNavigation';

describe('nextSidebarIndex', () => {
  it('returns null when list is empty or key is unrelated', () => {
    expect(nextSidebarIndex(0, 0, 'ArrowDown')).toBeNull();
    expect(nextSidebarIndex(1, 3, 'Enter')).toBeNull();
  });

  it('moves down and clamps at the end', () => {
    expect(nextSidebarIndex(0, 3, 'ArrowDown')).toBe(1);
    expect(nextSidebarIndex(2, 3, 'ArrowDown')).toBe(2);
  });

  it('moves up and clamps at the start', () => {
    expect(nextSidebarIndex(2, 3, 'ArrowUp')).toBe(1);
    expect(nextSidebarIndex(0, 3, 'ArrowUp')).toBe(0);
  });

  it('jumps to first/last on Home and End', () => {
    expect(nextSidebarIndex(2, 4, 'Home')).toBe(0);
    expect(nextSidebarIndex(1, 4, 'End')).toBe(3);
  });
});
