import type { Highlight } from '@/types';
import { DEFAULT_HIGHLIGHT_COLOR } from '@/constants/highlight';
import { isCommentOnly, isFigure } from './comments';

/** What to do with highlights made in another session. */
export type OtherSessions = 'hide' | 'faded' | 'show';

export interface HighlightFilter {
  others: OtherSessions;
  hiddenSessions: ReadonlySet<string>;
  hiddenColors: ReadonlySet<string>;
  /** Shown whatever the rest says: a link led to it, or it was just made. */
  keep: ReadonlySet<string>;
}

export interface FilteredHighlights {
  shown: Highlight[];
  fadedIds: ReadonlySet<string>;
  hiddenCount: number;
  /** How many of each color, before the color filter. */
  colors: ReadonlyMap<string, number>;
  /** How many of each other session, before any filter. */
  sessions: ReadonlyMap<string, number>;
}

const NONE: ReadonlySet<string> = new Set();
export const ALL_SHOWN: HighlightFilter = { others: 'show', hiddenSessions: NONE, hiddenColors: NONE, keep: NONE };

/** Comments and figures are drawn without one. */
export const highlightColor = (h: Highlight): string | null =>
  isCommentOnly(h) || isFigure(h) ? null : (h.metadata?.color ?? DEFAULT_HIGHLIGHT_COLOR).toLowerCase();

/** The other session a highlight was made in. Null for this one and for shared highlights, which have none. */
export const otherSessionOf = (h: Highlight, sessionId: string | undefined): string | null =>
  sessionId && h.session_id && h.session_id !== sessionId ? h.session_id : null;

const toggled = (set: ReadonlySet<string>, value: string): ReadonlySet<string> => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

export const toggleColor = ({ hiddenColors }: HighlightFilter, color: string): Pick<HighlightFilter, 'hiddenColors'> => ({
  hiddenColors: toggled(hiddenColors, color),
});

export const isOnlyColor = ({ hiddenColors }: HighlightFilter, color: string, colors: string[]): boolean =>
  colors.every((c) => hiddenColors.has(c) === (c !== color));

/** One color alone, or all of them again when it already is. */
export const onlyColor = (filter: HighlightFilter, color: string, colors: string[]): Pick<HighlightFilter, 'hiddenColors'> => ({
  hiddenColors: new Set(isOnlyColor(filter, color, colors) ? [] : colors.filter((c) => c !== color)),
});

/** Picking a session while all are hidden shows that one alone. */
export const toggleSession = (
  { others, hiddenSessions }: HighlightFilter,
  id: string,
  sessions: string[]
): Pick<HighlightFilter, 'others' | 'hiddenSessions'> =>
  others === 'hide'
    ? { others: 'show', hiddenSessions: new Set(sessions.filter((s) => s !== id)) }
    : { others, hiddenSessions: toggled(hiddenSessions, id) };

const add = (counts: Map<string, number>, key: string): void => void counts.set(key, (counts.get(key) ?? 0) + 1);

export function filterHighlights(highlights: Highlight[], filter: HighlightFilter, sessionId: string | undefined): FilteredHighlights {
  const { others, hiddenSessions, hiddenColors, keep } = filter;
  const colors = new Map<string, number>();
  const sessions = new Map<string, number>();
  const fadedIds = new Set<string>();

  const shown = highlights.filter((h) => {
    const from = otherSessionOf(h, sessionId);
    if (from) add(sessions, from);
    const isKept = keep.has(h.id);
    if (from && !isKept && (others === 'hide' || hiddenSessions.has(from))) return false;
    const color = highlightColor(h);
    if (color) add(colors, color);
    if (color && !isKept && hiddenColors.has(color)) return false;
    if (from && others === 'faded') fadedIds.add(h.id);
    return true;
  });

  return { shown, fadedIds, hiddenCount: highlights.length - shown.length, colors, sessions };
}
