export function nextSidebarIndex(current: number, total: number, key: string): number | null {
  if (total <= 0) return null;
  if (key === 'ArrowDown') return Math.min(total - 1, current + 1);
  if (key === 'ArrowUp') return Math.max(0, current - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}
