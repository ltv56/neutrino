import type { Highlight } from '@/types';
import { isCommentOnly, isFigure } from './comments';
import { DEFAULT_HIGHLIGHT_COLOR, displayHighlightColor } from '@/constants/highlight';

export const highlightAccent = (highlight: Highlight): string =>
  isCommentOnly(highlight) || isFigure(highlight)
    ? 'var(--info)'
    : displayHighlightColor(highlight.metadata?.color || DEFAULT_HIGHLIGHT_COLOR);
