const DAY_MS = 86_400_000;

export function daysLeft(deletedAt: string, keepDays: number, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(deletedAt) + keepDays * DAY_MS - now.getTime()) / DAY_MS));
}

export function deletedLabel(deletedAt: string, now: Date): string {
  const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded: a day with a clock change is not 24 hours.
  const days = Math.round((startOfDay(now) - startOfDay(new Date(deletedAt))) / DAY_MS);
  if (days <= 0) return 'today';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function expiredCount(items: { deleted_at: string }[], keepDays: number | null, now: Date): number {
  if (keepDays === null) return 0;
  return items.filter((item) => Date.parse(item.deleted_at) + keepDays * DAY_MS <= now.getTime()).length;
}
