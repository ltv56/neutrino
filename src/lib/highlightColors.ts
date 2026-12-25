import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_PALETTE, type HighlightColor } from '@/constants/highlight';

const KEY = 'neutrino.highlightColors';
const CHANGED = 'highlight-colors-changed';

export interface HighlightColorPreferences {
  /** Every color on the bar over a selection, or one button with the last color used. */
  picker: 'all' | 'last';
  /** Colors taken off the bar. */
  hidden: string[];
  /** What the reader calls a color. */
  labels: Record<string, string>;
  last: string;
}

const DEFAULTS: HighlightColorPreferences = { picker: 'all', hidden: [], labels: {}, last: DEFAULT_HIGHLIGHT_COLOR };

const isText = (value: unknown): value is string => typeof value === 'string';

function parse(raw: string | null): HighlightColorPreferences {
  let saved: Partial<Record<keyof HighlightColorPreferences, unknown>> | null;
  try {
    saved = JSON.parse(raw ?? 'null');
  } catch {
    saved = null;
  }
  const { picker, hidden, labels, last } = saved ?? {};
  return {
    picker: picker === 'last' ? 'last' : 'all',
    hidden: Array.isArray(hidden) ? hidden.filter(isText) : [],
    labels:
      labels && typeof labels === 'object' && !Array.isArray(labels)
        ? Object.fromEntries(Object.entries(labels).filter((entry): entry is [string, string] => isText(entry[1])))
        : {},
    last: isText(last) ? last : DEFAULTS.last,
  };
}

let cached: { raw: string | null; preferences: HighlightColorPreferences } = { raw: null, preferences: DEFAULTS };

/** The same object until a choice changes, as `useSyncExternalStore` needs. */
export function highlightColors(): HighlightColorPreferences {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    // storage is only a convenience
  }
  if (raw !== cached.raw) cached = { raw, preferences: parse(raw) };
  return cached.preferences;
}

export function setHighlightColors(next: Partial<HighlightColorPreferences>): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...highlightColors(), ...next }));
  } catch {
    // storage is only a convenience
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function watchHighlightColors(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

/** The colors of the bar, never none. */
export function shownColors({ hidden }: HighlightColorPreferences): readonly HighlightColor[] {
  const shown = HIGHLIGHT_PALETTE.filter((color) => !hidden.includes(color.value));
  return shown.length > 0 ? shown : HIGHLIGHT_PALETTE.slice(0, 1);
}

/** The color to mark with when the reader picked none. */
export function defaultHighlightColor(): string {
  const preferences = highlightColors();
  const shown = shownColors(preferences);
  const last = preferences.picker === 'last' && shown.find((color) => color.value === preferences.last);
  return (last || shown[0]).value;
}

export function colorLabel({ labels }: HighlightColorPreferences, value: string): string {
  const color = HIGHLIGHT_PALETTE.find((c) => c.value === value.toLowerCase());
  return labels[value.toLowerCase()]?.trim() || color?.name || 'Other';
}
