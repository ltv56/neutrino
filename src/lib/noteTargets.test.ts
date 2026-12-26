import { describe, expect, it } from 'vitest';
import { blockRange, currentTarget, findTarget, focusTarget, isNoteTabShown, registerTarget, removeBlock } from './noteTargets';

const target = (id: string, panelId?: string) => ({ id, panelId, title: () => id, insert: () => {}, remove: () => true });

describe('noteTargets', () => {
  it('prefers the note used last and falls back when it closes', () => {
    const a = target('a');
    const offA = registerTarget(a);
    const offB = registerTarget(target('b'));
    expect(currentTarget()?.id).toBe('b');
    focusTarget(a);
    expect(currentTarget()?.id).toBe('a');
    offA();
    expect(currentTarget()?.id).toBe('b');
    expect(findTarget('a')).toBeUndefined();
    offB();
    expect(currentTarget()).toBeUndefined();
  });

  it('sends a quote to the note beside its own PDF, whichever was used last', () => {
    const offs = [target('mine', 'pdf1'), target('theirs', 'pdf2'), target('tab')].map(registerTarget);
    expect(currentTarget('pdf1')?.id).toBe('mine');
    // the note of another PDF is not a place for it
    expect(currentTarget('pdf3')?.id).toBe('tab');
    offs[2]();
    expect(currentTarget('pdf3')).toBeUndefined();
    offs.forEach((off) => off());
  });

  it('tells two editors of one note apart', () => {
    const inTab = target('n');
    const inPanel = target('n', 'pdf1');
    const offs = [inTab, inPanel].map(registerTarget);
    expect(findTarget('n')).toBe(inPanel);
    focusTarget(inTab);
    focusTarget(inTab);
    expect(findTarget('n')).toBe(inTab);
    expect(findTarget('n', 'pdf1')).toBe(inPanel);
    expect(isNoteTabShown('n')).toBe(true);
    offs[0]();
    expect(isNoteTabShown('n')).toBe(false);
    offs[1]();
  });

  it('reports only the range to cut, so the rest of the editor is not redrawn', () => {
    expect(blockRange('x\nQ\ny\n', 'Q')).toEqual({ from: 2, to: 4 });
    expect(blockRange('x', 'Q')).toBeNull();
  });

  it('removes only the last copy of an inserted block, with its line break', () => {
    expect(removeBlock('x\nQ\ny\nQ\n', 'Q')).toBe('x\nQ\ny\n');
    // an edited quote is not found, and the caller has to say so
    expect(removeBlock('no block here', 'Q')).toBeNull();
  });
});
