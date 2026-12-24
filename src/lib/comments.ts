import type { Highlight } from '@/types';

export const isCommentOnly = (h: Highlight): boolean => h.metadata?.kind === 'comment';

// A box drawn over a figure or table, not selected text
export const isFigure = (h: Highlight): boolean => Boolean(h.position_data?.area);

// A card exists for comment-only anchors and for highlights that got a note or a linked note
export const hasComment = (h: Highlight): boolean =>
  isCommentOnly(h) || Boolean(h.note) || Boolean(h.linked_note_id);

export const countComments = (highlights: Highlight[]): number => highlights.filter(hasComment).length;
