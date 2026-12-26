import { describe, expect, it } from 'vitest';
import { freeTitle, notesOfPaper, paperNoteId, withPaperNote } from './paperNote';

const note = (id: string, updated_at: string, document_id?: string) => ({ id, title: id, updated_at, document_id });

describe('notesOfPaper', () => {
  it('lists the notes that link to it or were made for it, last changed first', () => {
    const notes = [note('old', '2026-01-01'), note('other', '2026-05-01', 'p2'), note('made', '2026-02-01', 'p1'), note('new', '2026-03-01')];
    expect(notesOfPaper(notes, ['old', 'new', 'old', 'gone'], 'p1').map((n) => n.id)).toEqual(['new', 'made', 'old']);
  });
});

describe('freeTitle', () => {
  it('is named after the paper, without what a title cannot have', () => {
    expect(freeTitle('bert_paper.pdf', [])).toBe('bert_paper');
    expect(freeTitle('BERT: what is it?.PDF', [])).toBe('BERT what is it');
    expect(freeTitle('?.pdf', [])).toBe('Untitled');
  });

  it('counts up past the titles that are taken', () => {
    expect(freeTitle('a.pdf', ['a'])).toBe('a 2');
    expect(freeTitle('a.pdf', ['a', 'a 2', 'a 4'])).toBe('a 3');
  });
});

describe('the note kept for a paper', () => {
  it('comes back for that paper only', () => {
    const saved = withPaperNote(withPaperNote(null, 'p1', 'n1'), 'p2', 'n2');
    expect(paperNoteId(saved, 'p1')).toBe('n1');
    expect(paperNoteId(saved, 'p2')).toBe('n2');
    expect(paperNoteId(saved, 'p3')).toBeNull();
  });

  it('is dropped when the note is gone', () => {
    expect(paperNoteId(withPaperNote(withPaperNote(null, 'p1', 'n1'), 'p1', null), 'p1')).toBeNull();
  });

  it('survives what it cannot read', () => {
    for (const saved of ['', '{', 'null', '7', '[]', '"x"', '{"p1":7}', '{"p1":null}']) {
      expect(paperNoteId(saved, 'p1')).toBeNull();
      expect(paperNoteId(withPaperNote(saved, 'p1', 'n1'), 'p1')).toBe('n1');
    }
    expect(paperNoteId('{}', 'constructor')).toBeNull();
  });
});
