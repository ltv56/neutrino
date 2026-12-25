import { describe, expect, it } from 'vitest';
import { cycleTab, nextTabIndex, tabAfterClose, shownTabId } from './tabNavigation';

describe('nextTabIndex', () => {
  it('moves right and wraps to the first tab', () => {
    expect(nextTabIndex(0, 3, 'ArrowRight')).toBe(1);
    expect(nextTabIndex(2, 3, 'ArrowRight')).toBe(0);
  });

  it('moves left and wraps to the last tab', () => {
    expect(nextTabIndex(1, 3, 'ArrowLeft')).toBe(0);
    expect(nextTabIndex(0, 3, 'ArrowLeft')).toBe(2);
  });

  it('jumps to the ends', () => {
    expect(nextTabIndex(1, 3, 'Home')).toBe(0);
    expect(nextTabIndex(1, 3, 'End')).toBe(2);
  });

  it('ignores other keys and empty lists', () => {
    expect(nextTabIndex(1, 3, 'a')).toBeNull();
    expect(nextTabIndex(0, 0, 'ArrowRight')).toBeNull();
  });
});

const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('tabAfterClose', () => {
  it('moves to the tab on the right, or the left one at the end', () => {
    expect(tabAfterClose(tabs, 'a', 'a')).toBe('b');
    expect(tabAfterClose(tabs, 'b', 'b')).toBe('c');
    expect(tabAfterClose(tabs, 'c', 'c')).toBe('b');
  });

  it('keeps the shown tab when another one is closed', () => {
    expect(tabAfterClose(tabs, 'a', 'c')).toBe('a');
    expect(tabAfterClose(tabs, 'c', 'a')).toBe('c');
  });

  it('has nothing to show after the last tab', () => {
    expect(tabAfterClose([{ id: 'a' }], 'a', 'a')).toBeUndefined();
  });

  it('leaves everything as it is when the closed tab is already gone', () => {
    expect(tabAfterClose(tabs, 'b', 'gone')).toBe('b');
    expect(tabAfterClose(tabs, 'gone', 'gone')).toBe('gone');
  });
});

describe('cycleTab', () => {
  it('follows the order of the strip and wraps at both ends', () => {
    expect(cycleTab(tabs, 'a', 1)).toBe('b');
    expect(cycleTab(tabs, 'c', 1)).toBe('a');
    expect(cycleTab(tabs, 'a', -1)).toBe('c');
  });

  it('stays on the only tab', () => {
    expect(cycleTab([{ id: 'a' }], 'a', 1)).toBe('a');
  });

  it('starts from the first tab when none is shown', () => {
    expect(cycleTab(tabs, 'gone', 1)).toBe('a');
    expect(cycleTab([], 'gone', 1)).toBeUndefined();
  });
});

describe('shownTabId', () => {
  const tabs = [{ id: 'a' }, { id: 'b' }];

  it('is the chosen tab while it is there', () => {
    expect(shownTabId(tabs, 'b')).toBe('b');
  });

  it('falls back to the first tab once the chosen one is gone', () => {
    expect(shownTabId(tabs, 'gone')).toBe('a');
  });

  it('is empty for a pane without tabs', () => {
    expect(shownTabId([], 'gone')).toBe('');
  });
});
