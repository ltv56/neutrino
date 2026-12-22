import { describe, it, expect } from 'vitest';
import {
  filterPdfPaths,
  resolveDropTarget,
  summarizeDropOutcomes,
  type DropImportOutcome,
  type Rect,
} from './dropImport';

const libraryRect: Rect = { left: 300, top: 400, right: 700, bottom: 500 };

describe('filterPdfPaths', () => {
  it('keeps only .pdf paths case-insensitively', () => {
    expect(filterPdfPaths(['a.pdf', 'b.PDF', 'notes.md', 'img.png'])).toEqual(['a.pdf', 'b.PDF']);
  });
});

describe('resolveDropTarget', () => {
  it('returns library when there is no active session', () => {
    expect(resolveDropTarget({ x: 100, y: 100 }, libraryRect, false, 1)).toBe('library');
  });

  it('defaults to session when cursor is outside the library zone', () => {
    expect(resolveDropTarget({ x: 150, y: 200 }, libraryRect, true, 1)).toBe('session');
  });

  it('returns library when cursor is inside the library zone with DPI scaling', () => {
    // Physical (1000, 900) at 2x DPI => logical (500, 450), inside [300..700, 400..500]
    expect(resolveDropTarget({ x: 1000, y: 900 }, libraryRect, true, 2)).toBe('library');
    // Physical (400, 450) at 2x DPI => logical (200, 225), outside
    expect(resolveDropTarget({ x: 400, y: 450 }, libraryRect, true, 2)).toBe('session');
  });

  it('defaults to session when position or rect is missing', () => {
    expect(resolveDropTarget(undefined, libraryRect, true, 1)).toBe('session');
    expect(resolveDropTarget({ x: 500, y: 450 }, null, true, 1)).toBe('session');
  });
});

describe('summarizeDropOutcomes', () => {
  it('builds delete + unlink undo plan for newly created PDF added to session', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: true, addedToSession: true },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'session', 'Transformer Study');
    expect(summary.type).toBe('success');
    expect(summary.message).toBe('Added 1 PDF to "Transformer Study"');
    expect(summary.undoPlan).toEqual({
      removeFromSessionIds: ['d1'],
      deleteDocuments: [{ id: 'd1', filePath: 'vault/a.pdf' }],
    });
  });

  it('only unlinks from session on undo when PDF already existed in library', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: false, addedToSession: true },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'session', 'Transformer Study');
    expect(summary.type).toBe('info');
    expect(summary.message).toBe('Already in library, added to "Transformer Study"');
    expect(summary.undoPlan).toEqual({
      removeFromSessionIds: ['d1'],
      deleteDocuments: [],
    });
  });

  it('builds delete-only undo plan when imported to library only', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: true, addedToSession: false },
      { documentId: 'd2', filePath: 'vault/b.pdf', created: true, addedToSession: false },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'library');
    expect(summary.type).toBe('success');
    expect(summary.message).toBe('Imported 2 PDFs to Library');
    expect(summary.undoPlan).toEqual({
      removeFromSessionIds: [],
      deleteDocuments: [
        { id: 'd1', filePath: 'vault/a.pdf' },
        { id: 'd2', filePath: 'vault/b.pdf' },
      ],
    });
  });

  it('returns info with no undo plan when all PDFs are already present', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: false, addedToSession: false },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'session', 'Transformer Study');
    expect(summary.type).toBe('info');
    expect(summary.message).toBe('Already in your library');
    expect(summary.undoPlan).toBeNull();
  });

  it('handles mixed new + existing PDFs added to session safely', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: true, addedToSession: true },
      { documentId: 'd2', filePath: 'vault/b.pdf', created: false, addedToSession: true },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'session', 'Transformer Study');
    expect(summary.type).toBe('success');
    expect(summary.message).toBe('Added 2 PDFs to "Transformer Study" (1 new, 1 from library)');
    expect(summary.undoPlan).toEqual({
      removeFromSessionIds: ['d1', 'd2'],
      deleteDocuments: [{ id: 'd1', filePath: 'vault/a.pdf' }],
    });
  });

  it('never deletes a restored document on undo, and says it was restored', () => {
    const restored: DropImportOutcome = { documentId: 'd1', filePath: 'vault/a.pdf', created: false, addedToSession: false, restored: true };

    expect(summarizeDropOutcomes([restored], 'library')).toEqual({ type: 'info', message: 'Restored from Trash', undoPlan: null });

    const added = summarizeDropOutcomes([{ ...restored, addedToSession: true }], 'session', 'Study');
    expect(added.message).toBe('Restored from Trash, added to "Study"');
    expect(added.undoPlan).toEqual({ removeFromSessionIds: ['d1'], deleteDocuments: [] });
  });

  it('mentions restored files next to the others', () => {
    const outcomes: DropImportOutcome[] = [
      { documentId: 'd1', filePath: 'vault/a.pdf', created: false, addedToSession: true, restored: true },
      { documentId: 'd2', filePath: 'vault/b.pdf', created: false, addedToSession: true },
    ];
    const summary = summarizeDropOutcomes(outcomes, 'session', 'Study');
    expect(summary.message).toBe('Already in library, added to "Study". Restored 1 from Trash');
    expect(summary.undoPlan).toEqual({ removeFromSessionIds: ['d1', 'd2'], deleteDocuments: [] });
  });
});
