import { parseStamp } from './formatCommentTime';

const RECENT_LIMIT = 4;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Stamped {
  updated_at: string;
}

interface Readable extends Stamped {
  reading_progress: number;
}

const newestFirst = (a: Stamped, b: Stamped): number =>
  parseStamp(b.updated_at).getTime() - parseStamp(a.updated_at).getTime();

export function recentPapers<T extends Readable>(documents: T[]): { current: T | null; others: T[] } {
  const opened = documents.filter((d) => d.reading_progress > 0).sort(newestFirst);
  const unopened = documents.filter((d) => d.reading_progress <= 0).sort(newestFirst);
  const [current = null, ...rest] = opened;
  return { current, others: [...rest, ...unopened].slice(0, RECENT_LIMIT) };
}

/** Notes that wait in the Inbox are left out: Home shows them in a card of their own. */
export function recentNotes<T extends Stamped & { id: string }>(
  notes: T[],
  waiting: { id: string; copies: string[] }[] = []
): T[] {
  const hidden = new Set(waiting.flatMap(({ id, copies }) => [id, ...copies]));
  return notes.filter(({ id }) => !hidden.has(id)).sort(newestFirst).slice(0, RECENT_LIMIT);
}

// the backend sends metadata as a JSON string
export function pageCount(metadata: unknown): number | null {
  try {
    const value: unknown = typeof metadata === 'string' ? JSON.parse(metadata) : metadata;
    const count = (value as { page_count?: unknown } | null | undefined)?.page_count;
    return typeof count === 'number' && count > 0 ? count : null;
  } catch {
    return null;
  }
}

export function formatAgo(stamp: string, now: Date = new Date()): string {
  const date = parseStamp(stamp);
  if (Number.isNaN(date.getTime())) return '';

  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;

  const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return `${Math.floor(minutes / 60)} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}
