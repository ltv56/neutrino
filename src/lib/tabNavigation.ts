export const nextTabIndex = (current: number, count: number, key: string): number | null => {
  if (count === 0) return null;
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};

interface WithId {
  id: string;
}

/** The tab to show once `closedId` is gone: the shown one, else its right neighbour, else its left one. */
export const tabAfterClose = (tabs: WithId[], activeId: string, closedId: string): string | undefined => {
  const at = tabs.findIndex((tab) => tab.id === closedId);
  if (activeId !== closedId || at === -1) return activeId;
  return (tabs[at + 1] ?? tabs[at - 1])?.id;
};

/** The next (1) or previous (-1) tab of the strip, going round at the ends. */
export const cycleTab = (tabs: WithId[], activeId: string, direction: 1 | -1): string | undefined => {
  const at = tabs.findIndex((tab) => tab.id === activeId);
  if (at === -1) return tabs[0]?.id;
  return tabs[(at + direction + tabs.length) % tabs.length].id;
};

/** The tab a pane shows: the chosen one, or the first once that one is gone. */
export const shownTabId = (tabs: WithId[], chosenId: string): string =>
  (tabs.find((tab) => tab.id === chosenId) ?? tabs[0])?.id ?? '';
