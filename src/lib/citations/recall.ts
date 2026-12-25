import type { Highlight } from '@/types';
import { isFigure } from '@/lib/comments';

const SHOWN = 2;

/** The highlights that bring a paper back to mind: those with a comment first, then the newest. */
export function recall(highlights: Highlight[]): { shown: Highlight[]; more: number } {
  const readable = highlights.filter((h) => h.event_type === 'highlight' && (h.content?.trim() || h.note?.trim() || isFigure(h)));
  const sorted = [...readable].sort(
    (a, b) => Number(Boolean(b.note?.trim())) - Number(Boolean(a.note?.trim())) || b.created_at.localeCompare(a.created_at)
  );
  return { shown: sorted.slice(0, SHOWN), more: Math.max(0, sorted.length - SHOWN) };
}

export const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

export function progressLabel(page: number, pageCount: number): string {
  if (page <= 0) return 'Not opened yet';
  return pageCount > 0 ? `Read to page ${page} of ${pageCount}` : `Read to page ${page}`;
}

/** "unidirec- tional": the line of the PDF ended there. */
export const joinBroken = (text: string): string => text.replace(/(\p{L})-\s+(?=\p{Ll})/gu, '$1');

/** A reference as text, without its number in the list. */
export const withoutLabel = (text: string): string => text.replace(/^\s*(?:\[[^\]]{1,12}\]|\d{1,3}\.)\s*/, '');
