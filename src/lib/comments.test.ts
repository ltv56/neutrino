import { describe, expect, it } from 'vitest';
import type { Highlight } from '@/types';
import { countComments, hasComment, isCommentOnly } from './comments';

const h = (over: Partial<Highlight>): Highlight => ({
  id: 'x',
  document_id: 'd',
  event_type: 'highlight',
  page_number: 1,
  position_data: { rects: [] },
  created_at: '',
  updated_at: '',
  ...over,
});

describe('comments', () => {
  it('recognises comment-only anchors', () => {
    expect(isCommentOnly(h({ metadata: { kind: 'comment' } }))).toBe(true);
    expect(isCommentOnly(h({ metadata: { color: '#ffff00' } }))).toBe(false);
  });

  it('a highlight has a comment when it carries a note or a linked note', () => {
    expect(hasComment(h({ note: 'text' }))).toBe(true);
    expect(hasComment(h({ linked_note_id: 'n1' }))).toBe(true);
    expect(hasComment(h({}))).toBe(false);
    expect(hasComment(h({ metadata: { kind: 'comment' } }))).toBe(true);
  });

  it('counts only highlights that have a comment', () => {
    expect(countComments([h({ note: 'a' }), h({}), h({ metadata: { kind: 'comment' } })])).toBe(2);
    expect(countComments([])).toBe(0);
  });
});
