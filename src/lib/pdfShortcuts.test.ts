import { describe, expect, it } from 'vitest';
import { isEditableEventTarget } from './pdfShortcuts';

describe('isEditableEventTarget', () => {
  it('blocks shortcuts inside inputs, textareas, selects, and contenteditable', () => {
    expect(isEditableEventTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableEventTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableEventTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('blocks shortcuts inside CodeMirror editors', () => {
    expect(
      isEditableEventTarget({
        tagName: 'DIV',
        closest: (sel) => (sel.includes('.cm-editor') ? {} : null),
      })
    ).toBe(true);
  });

  it('allows shortcuts on plain viewer elements', () => {
    expect(isEditableEventTarget({ tagName: 'DIV', closest: () => null })).toBe(false);
    expect(isEditableEventTarget(null)).toBe(false);
  });
});
