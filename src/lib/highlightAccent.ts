import type { Highlight } from '@/types';
import { DEFAULT_HIGHLIGHT_COLOR, displayHighlightColor } from '@/constants/highlight';

export const highlightAccent = (highlight: Highlight): string =>
  highlight.metadata?.kind === 'comment'
    ? 'var(--info)'
    : displayHighlightColor(highlight.metadata?.color || DEFAULT_HIGHLIGHT_COLOR);
