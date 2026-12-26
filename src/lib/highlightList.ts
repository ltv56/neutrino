import type { Highlight } from '@/types';
import { joinBroken } from './citations/recall';
import { isFigure } from './comments';
import { filterHighlights, type HighlightFilter } from './highlightFilter';

export interface PageGroup {
  page: number;
  highlights: Highlight[];
}

/** Keeps the order the highlights come in, which is the reading order. */
export function groupByPage(highlights: Highlight[]): PageGroup[] {
  const groups = new Map<number, Highlight[]>();
  for (const h of highlights) {
    const group = groups.get(h.page_number);
    if (group) group.push(h);
    else groups.set(h.page_number, [h]);
  }
  return [...groups].map(([page, inPage]) => ({ page, highlights: inPage })).sort((a, b) => a.page - b.page);
}

/** The group of the page on screen, or the last one before it. */
export const nearestGroup = (groups: PageGroup[], page: number): PageGroup | undefined =>
  groups.filter((group) => group.page <= page).at(-1) ?? groups[0];

export const quoteOf = (h: Highlight): string =>
  joinBroken(h.content ?? '').replace(/\s+/g, ' ').trim() || (isFigure(h) ? 'Figure' : 'No text');

export interface ListNotice {
  text: string;
  /** What its button does. */
  action: 'show' | 'hide';
}

const fromOthers = (n: number): string => `${n} from ${n === 1 ? 'another session' : 'other sessions'}`;

/** Why the list is not everything there is. Null when it is, and nothing in it is from elsewhere. */
export function listNotice(highlights: Highlight[], filter: HighlightFilter, sessionId: string | undefined): ListNotice | null {
  const { hiddenCount, sessions } = filterHighlights(highlights, filter, sessionId);
  const bySession = filterHighlights(highlights, { ...filter, hiddenColors: new Set() }, sessionId).hiddenCount;
  const byColor = hiddenCount - bySession;
  if (bySession > 0 && byColor > 0) return { text: `Hidden: ${fromOthers(bySession)}, ${byColor} by color`, action: 'show' };
  if (bySession > 0) return { text: `${fromOthers(bySession)} hidden`, action: 'show' };
  if (byColor > 0) return { text: `${byColor} hidden by color`, action: 'show' };
  const others = [...sessions.values()].reduce((sum, n) => sum + n, 0);
  return others > 0 ? { text: `Showing ${fromOthers(others)}`, action: 'hide' } : null;
}
