/**
 * Highlight system constants
 */

export const HIGHLIGHT_COLORS = {
  YELLOW: '#ffff00', // Default yellow
  GREEN: '#00ff00', // Green
  BLUE: '#00bfff', // Light blue
  PINK: '#ff69b4', // Hot pink
  ORANGE: '#ffa500', // Orange
  RED: '#ff4500',
  PURPLE: '#a855f7',
  GRAY: '#9ca3af',
} as const;

export interface HighlightColor {
  value: string;
  name: string;
  /** What the color could stand for. Only shown as a suggestion: the reader names it, or not. */
  hint: string;
}

/** In the order of the bar over a selection. */
export const HIGHLIGHT_PALETTE: readonly HighlightColor[] = [
  { value: HIGHLIGHT_COLORS.YELLOW, name: 'Yellow', hint: 'Key point' },
  { value: HIGHLIGHT_COLORS.BLUE, name: 'Blue', hint: 'Method' },
  { value: HIGHLIGHT_COLORS.GREEN, name: 'Green', hint: 'Evidence' },
  { value: HIGHLIGHT_COLORS.PINK, name: 'Pink', hint: 'Question' },
  { value: HIGHLIGHT_COLORS.ORANGE, name: 'Orange', hint: 'Definition' },
  { value: HIGHLIGHT_COLORS.RED, name: 'Red', hint: 'Disagree' },
  { value: HIGHLIGHT_COLORS.PURPLE, name: 'Purple', hint: 'My idea' },
  { value: HIGHLIGHT_COLORS.GRAY, name: 'Gray', hint: 'Background' },
];

export const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS.YELLOW;

// Stored colors are neon; draw softer tones so text stays readable. Unknown colors pass through.
const DISPLAY_COLORS: Record<string, string> = {
  [HIGHLIGHT_COLORS.YELLOW]: '#facc15',
  [HIGHLIGHT_COLORS.GREEN]: '#4ade80',
  [HIGHLIGHT_COLORS.BLUE]: '#38bdf8',
  [HIGHLIGHT_COLORS.PINK]: '#f472b6',
  [HIGHLIGHT_COLORS.ORANGE]: '#fb923c',
  [HIGHLIGHT_COLORS.RED]: '#ef4444',
  [HIGHLIGHT_COLORS.PURPLE]: '#a78bfa',
};

export function displayHighlightColor(stored: string): string {
  return DISPLAY_COLORS[stored.toLowerCase()] ?? stored;
}

