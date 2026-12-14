import { describe, expect, it } from 'vitest';
import { blockRange, currentTarget, findTarget, focusTarget, registerTarget, removeBlock } from './noteTargets';

const target = (id: string) => ({ id, title: () => id, insert: () => {}, remove: () => true });

describe('noteTargets', () => {
  it('prefers the note used last and falls back when it closes', () => {
    const offA = registerTarget(target('a'));
    const offB = registerTarget(target('b'));
    expect(currentTarget()?.id).toBe('b');
    focusTarget('a');
    expect(currentTarget()?.id).toBe('a');
    offA();
    expect(currentTarget()?.id).toBe('b');
    expect(findTarget('a')).toBeUndefined();
    offB();
    expect(currentTarget()).toBeUndefined();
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
