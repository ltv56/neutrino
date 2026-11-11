/**
 * Highlight system constants
 */

export const HIGHLIGHT_COLORS = {
  YELLOW: '#ffff00', // Default yellow
  GREEN: '#00ff00', // Green
  BLUE: '#00bfff', // Light blue
  PINK: '#ff69b4', // Hot pink
  ORANGE: '#ffa500', // Orange
} as const;

export const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS.YELLOW;

// Stored colors are neon; draw softer tones so text stays readable. Unknown colors pass through.
const DISPLAY_COLORS: Record<string, string> = {
  [HIGHLIGHT_COLORS.YELLOW]: '#facc15',
  [HIGHLIGHT_COLORS.GREEN]: '#4ade80',
  [HIGHLIGHT_COLORS.BLUE]: '#38bdf8',
  [HIGHLIGHT_COLORS.PINK]: '#f472b6',
  [HIGHLIGHT_COLORS.ORANGE]: '#fb923c',
};

export function displayHighlightColor(stored: string): string {
  return DISPLAY_COLORS[stored.toLowerCase()] ?? stored;
}
export const DEFAULT_HIGHLIGHT_OPACITY = 1;

// Minimum selection size to avoid accidental clicks (in pixels)
export const MIN_SELECTION_SIZE = 5;
